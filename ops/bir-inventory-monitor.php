<?php
/**
 * BIR inventory health monitor. CLI only; never changes inventory or search data.
 * Suggested cron: every five minutes, independently of bir-inventory-refresh.php.
 * --dry-run reads real health but writes no state and sends no email.
 * --self-test runs isolated, deterministic tests with no network, mail or file writes.
 * --test-notification sends one clearly labelled delivery test to Don only.
 * A monitor on this host cannot report a complete outage of this same host.
 */
declare(strict_types=1);

function birMonitorConfig(): array {
    return [
        'snapshot' => '/home/bircab5/bir-inventory-cache/snapshot.json',
        'status' => '/home/bircab5/bir-inventory-cache/status.json',
        'state' => '/home/bircab5/bir-inventory-monitor-state.json',
        'lock' => '/home/bircab5/bir-inventory-monitor.lock',
        'recipient' => 'don@bircabo.com',
        'snapshotUrl' => 'https://www.bircabo.com/api/search-pilot?mode=snapshot',
        'prosUrl' => 'https://www.caborealestatepros.com/search-cabo-mls-real-estate-listings.html?bir_internal=1',
        'maxBytes' => 12000000,
        'warnBytes' => 8000000,
        'warnAge' => 600,
        'maxAge' => 3600,
        'repeatSeconds' => 21600,
        'mailRetrySeconds' => 900,
    ];
}

function birMonitorJson(string $body): ?array {
    $decoded = json_decode($body, true);
    return json_last_error() === JSON_ERROR_NONE && is_array($decoded) ? $decoded : null;
}

/** Read a bounded file; a growing or oversized file is never loaded unboundedly. */
function birMonitorRead(string $path, int $maxBytes): ?string {
    $handle = @fopen($path, 'rb');
    if ($handle === false) return null;
    try {
        $body = stream_get_contents($handle, $maxBytes + 1);
        return is_string($body) && strlen($body) <= $maxBytes ? $body : null;
    } finally { fclose($handle); }
}

/** Only the two fixed public URLs in the configuration are requested. No provider scan. */
function birMonitorFetch(string $url, int $maxBytes): array {
    if (!function_exists('curl_init')) return ['ok' => false, 'reason' => 'curl_unavailable'];
    $body = ''; $oversize = false;
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => 'BIR-Inventory-Health/1.0',
        CURLOPT_HTTPHEADER => ['Accept: application/json, text/html;q=0.9', 'Cache-Control: no-cache'],
        CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$body, &$oversize, $maxBytes): int {
            if (strlen($body) + strlen($chunk) > $maxBytes) { $oversize = true; return 0; }
            $body .= $chunk;
            return strlen($chunk);
        },
    ]);
    $success = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_HTTP_CODE);
    $seconds = (float) curl_getinfo($curl, CURLINFO_TOTAL_TIME);
    curl_close($curl);
    if ($oversize) return ['ok' => false, 'reason' => 'oversize', 'http' => $status, 'seconds' => $seconds];
    if ($success === false || $status !== 200) return ['ok' => false, 'reason' => 'transport', 'http' => $status, 'seconds' => $seconds];
    return ['ok' => true, 'body' => $body, 'bytes' => strlen($body), 'http' => $status, 'seconds' => $seconds];
}

/** Validate count, identity, public eligibility and original freshness, without changing rows. */
function birMonitorSnapshot(?string $body, int $now, array $config): array {
    if ($body === null || strlen($body) > $config['maxBytes']) return ['valid' => false, 'reason' => 'missing_or_oversize'];
    $data = birMonitorJson($body);
    if ($data === null || ($data['complete'] ?? null) !== true || !isset($data['total']) || !is_int($data['total']) || $data['total'] < 0 || $data['total'] > 20000 || !isset($data['results']) || !is_array($data['results']) || count($data['results']) !== $data['total']) return ['valid' => false, 'reason' => 'incomplete'];
    $stamp = isset($data['fetchedAt']) && is_string($data['fetchedAt']) ? strtotime($data['fetchedAt']) : false;
    if ($stamp === false || $stamp > $now + 60) return ['valid' => false, 'reason' => 'timestamp'];
    $seen = [];
    foreach ($data['results'] as $row) {
        if (!is_array($row) || !isset($row['ListingKey']) || (!is_string($row['ListingKey']) && !is_int($row['ListingKey']))) return ['valid' => false, 'reason' => 'identity'];
        $key = (string) $row['ListingKey'];
        if ($key === '' || isset($seen[$key])) return ['valid' => false, 'reason' => 'duplicate'];
        if (($row['StandardStatus'] ?? '') !== 'Active' || ($row['InternetEntireListingDisplayYN'] ?? true) === false || ($row['PropertyType'] ?? '') === 'Reservations Only') return ['valid' => false, 'reason' => 'public_eligibility'];
        $seen[$key] = true;
    }
    $age = max(0, $now - $stamp);
    return ['valid' => true, 'age' => $age, 'expired' => $age >= $config['maxAge'], 'total' => $data['total'], 'bytes' => strlen($body), 'fetchedAt' => $data['fetchedAt']];
}

function birMonitorPros(string $html): bool {
    if (!preg_match('/<section\b[^>]*\bid=["\']current-mls-listings["\'][^>]*>(.*?)<\/section>/is', $html, $section)) return false;
    if (!preg_match('/<p\b[^>]*class=["\'][^"\']*\bbir-readable-status\b[^"\']*["\'][^>]*>(.*?)<\/p>/is', $section[1], $status)) return false;
    $text = html_entity_decode(strip_tags($status[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    return (bool) preg_match('/\b\d[\d,]* matching active listings?\b/i', $text)
        && strpos($text, 'Availability checked') !== false
        && strpos($html, 'https://www.bircabo.com/property-search.html') !== false;
}

function birMonitorEmptyState(): array {
    return ['version' => 1, 'streaks' => [], 'notifiedCodes' => [], 'lastSentAt' => 0, 'lastMailAttemptAt' => 0, 'mailFailed' => false];
}

/** Pure health evaluation. Endpoint transport failures must recur before warning. */
function birMonitorEvaluate(array $input, array $state, int $now, array $config): array {
    $issues = []; $metrics = []; $next = $state;
    $local = birMonitorSnapshot($input['snapshot'] ?? null, $now, $config);
    if (!$local['valid']) $issues['local_invalid'] = 'The stored complete inventory is missing, oversized or invalid.';
    else {
        $metrics['local'] = $local;
        if ($local['expired']) $issues['inventory_expired'] = 'The stored inventory has reached its existing one-hour freshness limit.';
        elseif ($local['age'] >= $config['warnAge']) $issues['refresh_delayed'] = 'No fresh complete inventory has been saved for at least ten minutes.';
        if ($local['bytes'] >= $config['warnBytes']) $issues['size_growth'] = 'Inventory is at least 8 MB; review capacity and mobile loading before the 12 MB safeguard.';
    }
    $status = isset($input['status']) && is_string($input['status']) ? birMonitorJson($input['status']) : null;
    $statusBad = $status === null || !array_key_exists('ok', $status) || !is_bool($status['ok']);
    // A fresh stored copy can survive a later failed refresh. Do not call that
    // recovery until the worker itself has completed a successful attempt.
    $workerHealthy = !$statusBad && $status['ok'] === true;
    // The existing worker writes status directly. Tolerate one read during its replacement.
    $next['streaks']['status'] = $statusBad ? min(1000, (int) ($state['streaks']['status'] ?? 0) + 1) : 0;
    if ($next['streaks']['status'] >= 2) $issues['worker_status_missing'] = 'The refresh worker status could not be read in two consecutive monitor runs.';
    elseif (!$statusBad && $status['ok'] === false && (int) ($status['failures'] ?? 0) >= 3) $issues['refresh_failures'] = 'The inventory refresh worker has failed at least three consecutive attempts.';
    $metrics['workerFailures'] = $status !== null ? max(0, (int) ($status['failures'] ?? 0)) : null;
    if (!empty($input['stateCorrupt'])) $issues['monitor_state_reset'] = 'The monitor state was unreadable; its notification history has been reset.';
    foreach (['bir', 'pros'] as $name) {
        $response = $input[$name] ?? ['ok' => false, 'reason' => 'transport'];
        $failure = empty($response['ok']);
        if (!$failure && $name === 'bir') {
            $public = birMonitorSnapshot($response['body'], $now, $config);
            if (!$public['valid'] || $public['expired']) {
                $issues['bir_inventory_invalid'] = 'BIR did not return a valid, complete inventory within the existing freshness limit.';
            } else {
                $metrics['public'] = $public;
                if ($public['age'] >= $config['warnAge']) $issues['bir_inventory_delayed'] = 'BIR is serving an inventory at least ten minutes old.';
                if ($local['valid'] && $public['fetchedAt'] === $local['fetchedAt'] && $public['total'] !== $local['total']) $issues['count_mismatch'] = 'The same inventory generation has different stored and public listing counts.';
            }
        } elseif (!$failure && !birMonitorPros($response['body'])) $failure = true;
        $next['streaks'][$name] = $failure ? min(1000, (int) ($state['streaks'][$name] ?? 0) + 1) : 0;
        if (($response['reason'] ?? '') === 'oversize') $issues[$name . '_oversize'] = strtoupper($name) . ' exceeded the monitor response-size safeguard.';
        if ($next['streaks'][$name] >= 2) $issues[$name . '_unavailable'] = strtoupper($name) . ' failed its public inventory check in two consecutive monitor runs.';
        $metrics[$name . 'Seconds'] = isset($response['seconds']) ? round((float) $response['seconds'], 2) : null;
        $metrics[$name . 'Http'] = isset($response['http']) ? (int) $response['http'] : null;
    }
    ksort($issues);
    $codes = array_keys($issues);
    $notified = is_array($state['notifiedCodes'] ?? null) ? $state['notifiedCodes'] : [];
    $mailBackoff = !empty($state['mailFailed']) && $now - (int) ($state['lastMailAttemptAt'] ?? 0) < $config['mailRetrySeconds'];
    $notice = null;
    if (!$mailBackoff && $codes && (!$notified || array_diff($codes, $notified) || $now - (int) ($state['lastSentAt'] ?? 0) >= $config['repeatSeconds'])) $notice = 'warning';
    elseif (!$mailBackoff && !$codes && $notified && !array_sum($next['streaks']) && $workerHealthy) $notice = 'recovery';
    $next['checkedAt'] = gmdate('c', $now);
    $next['currentCodes'] = $codes;
    return ['healthy' => !$issues && !array_sum($next['streaks']) && $workerHealthy, 'issues' => $issues, 'metrics' => $metrics, 'notice' => $notice, 'state' => $next];
}

function birMonitorMessage(array $result, int $now): array {
    $recovery = $result['notice'] === 'recovery';
    $subject = $recovery ? 'BIR MLS inventory checks recovered' : 'BIR MLS inventory early warning';
    $lines = [$recovery ? 'The BIR and PROS inventory checks are healthy again.' : 'The automatic inventory monitor found an issue that needs attention.', 'Checked: ' . gmdate('Y-m-d H:i:s', $now) . ' UTC', ''];
    foreach ($result['issues'] as $issue) $lines[] = '- ' . $issue;
    foreach (['local' => 'Stored inventory', 'public' => 'BIR public inventory'] as $key => $label) {
        if (isset($result['metrics'][$key])) {
            $m = $result['metrics'][$key];
            $lines[] = $label . ': ' . $m['total'] . ' listings; ' . number_format($m['bytes'] / 1000000, 2) . ' MB; age ' . (int) floor($m['age'] / 60) . ' minutes.';
        }
    }
    $lines[] = '';
    $lines[] = 'The monitor has not changed listings, filters, prices, the map or saved properties.';
    $lines[] = 'BIR search: https://www.bircabo.com/property-search.html';
    $lines[] = 'PROS search: https://www.caborealestatepros.com/search-cabo-mls-real-estate-listings.html';
    return ['subject' => $subject, 'body' => implode("\n", $lines) . "\n"];
}

function birMonitorApplyMail(array $result, bool $accepted, int $now): array {
    $state = $result['state'];
    $state['lastMailAttemptAt'] = $now;
    $state['mailFailed'] = !$accepted;
    if ($accepted) {
        $state['lastSentAt'] = $now;
        $state['notifiedCodes'] = array_keys($result['issues']);
    }
    return $state;
}

function birMonitorMail(string $recipient, string $subject, string $body): bool {
    // Fixed destination: the account owner. Never derive headers from fetched data.
    if ($recipient !== 'don@bircabo.com') throw new RuntimeException('Unexpected monitor recipient');
    return mail($recipient, $subject, $body, "From: BIR Inventory Monitor <don@bircabo.com>\r\nContent-Type: text/plain; charset=UTF-8\r\n");
}

function birMonitorSaveState(string $path, array $state): void {
    $json = json_encode($state, JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($json === false) throw new RuntimeException('Could not encode monitor state');
    $temp = tempnam(dirname($path), '.bir-monitor-');
    if ($temp === false) throw new RuntimeException('Could not stage monitor state');
    try {
        chmod($temp, 0600);
        if (file_put_contents($temp, $json . "\n", LOCK_EX) !== strlen($json) + 1 || !rename($temp, $path)) throw new RuntimeException('Could not save monitor state');
    } finally { if (is_file($temp)) unlink($temp); }
}

function birMonitorRun(array $args): int {
    $config = birMonitorConfig(); $now = time();
    if (count($args) > 1 || array_diff($args, ['--dry-run', '--self-test', '--test-notification'])) throw new RuntimeException('Use only one supported monitor option');
    if (in_array('--self-test', $args, true)) return birMonitorSelfTest();
    if (in_array('--test-notification', $args, true)) {
        $ok = birMonitorMail($config['recipient'], 'TEST: BIR MLS inventory warning delivery', "This is a delivery test for the approved BIR inventory early warning monitor.\nIt does not report an outage and does not change the websites.\n");
        echo $ok ? "Test message accepted by local mail server; inbox delivery still requires verification.\n" : "Test message rejected by local mail server.\n";
        return $ok ? 0 : 2;
    }
    $dry = in_array('--dry-run', $args, true);
    $lock = null;
    if (!$dry) {
        $lock = fopen($config['lock'], 'c');
        if (!$lock) throw new RuntimeException('Cannot open monitor lock');
        chmod($config['lock'], 0600);
        if (!flock($lock, LOCK_EX | LOCK_NB)) { fclose($lock); echo "Monitor already running.\n"; return 0; }
    }
    try {
        $stateBody = birMonitorRead($config['state'], 32768);
        $state = $stateBody !== null ? birMonitorJson($stateBody) : null;
        $stateCorrupt = is_file($config['state']) && ($state === null || ($state['version'] ?? null) !== 1 || !is_array($state['streaks'] ?? null) || !is_array($state['notifiedCodes'] ?? null));
        if ($state === null || $stateCorrupt) $state = birMonitorEmptyState();
        $input = [
            'snapshot' => birMonitorRead($config['snapshot'], $config['maxBytes']),
            'status' => birMonitorRead($config['status'], 32768),
            'stateCorrupt' => $stateCorrupt,
            'bir' => birMonitorFetch($config['snapshotUrl'], $config['maxBytes']),
            'pros' => birMonitorFetch($config['prosUrl'], 2000000),
        ];
        $result = birMonitorEvaluate($input, $state, $now, $config);
        $mailAccepted = null;
        if (!$dry && $result['notice'] !== null) {
            $message = birMonitorMessage($result, $now);
            $mailAccepted = birMonitorMail($config['recipient'], $message['subject'], $message['body']);
            $result['state'] = birMonitorApplyMail($result, $mailAccepted, $now);
        }
        if (!$dry) birMonitorSaveState($config['state'], $result['state']);
        echo json_encode(['checkedAt' => gmdate('c', $now), 'dryRun' => $dry, 'healthy' => $result['healthy'], 'issues' => $result['issues'], 'metrics' => $result['metrics'], 'consecutiveFailures' => $result['state']['streaks'], 'notification' => $dry && $result['notice'] ? 'would_' . $result['notice'] : $result['notice'], 'mailAccepted' => $mailAccepted], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
        return $mailAccepted === false ? 2 : ($result['issues'] ? 1 : 0);
    } finally { if ($lock) { flock($lock, LOCK_UN); fclose($lock); } }
}

function birMonitorSelfTest(): int {
    $now = 1800000000; $config = birMonitorConfig(); $count = 0;
    $assert = static function (bool $condition, string $name) use (&$count): void { if (!$condition) throw new RuntimeException('Self-test failed: ' . $name); $count++; };
    $row = ['ListingKey' => '123', 'StandardStatus' => 'Active', 'PropertyType' => 'Condos'];
    $data = ['complete' => true, 'total' => 1, 'results' => [$row], 'fetchedAt' => gmdate('c', $now - 60)];
    $body = json_encode($data);
    $html = '<section id="current-mls-listings"><p class="bir-readable-status">2,132 matching active listings · Availability checked Dec 10, 2026</p></section><a href="https://www.bircabo.com/property-search.html">Full search</a>';
    $input = ['snapshot' => $body, 'status' => '{"ok":true}', 'bir' => ['ok' => true, 'body' => $body], 'pros' => ['ok' => true, 'body' => $html]];
    $state = birMonitorEmptyState();
    $healthy = birMonitorEvaluate($input, $state, $now, $config);
    $assert(!$healthy['issues'] && $healthy['notice'] === null, 'healthy monitor is quiet');
    $assert(!birMonitorSnapshot(substr($body, 0, -1), $now, $config)['valid'], 'truncated JSON rejected');
    $changed = $data; $changed['total'] = 2;
    $assert(!birMonitorSnapshot(json_encode($changed), $now, $config)['valid'], 'count mismatch rejected');
    $changed['results'][] = $row;
    $assert(!birMonitorSnapshot(json_encode($changed), $now, $config)['valid'], 'duplicate identity rejected');
    $changed = $data; $changed['results'][0]['InternetEntireListingDisplayYN'] = false;
    $assert(!birMonitorSnapshot(json_encode($changed), $now, $config)['valid'], 'private listing rejected');
    $changed = $data; $changed['results'][0]['StandardStatus'] = 'Closed';
    $assert(!birMonitorSnapshot(json_encode($changed), $now, $config)['valid'], 'inactive listing rejected');
    $changed = $data; $changed['fetchedAt'] = gmdate('c', $now + 61);
    $assert(!birMonitorSnapshot(json_encode($changed), $now, $config)['valid'], 'future timestamp rejected');
    $changed['fetchedAt'] = gmdate('c', $now - 3600);
    $assert(birMonitorSnapshot(json_encode($changed), $now, $config)['expired'], 'one-hour expiration retained');
    $assert(!birMonitorPros(str_replace('2,132 matching active listings', 'Current listings and prices cannot be confirmed right now.', $html)), 'PROS unavailable status rejected');
    $assert(!birMonitorPros('<h1>Search MLS</h1>'), 'empty PROS shell rejected');
    $networkInput = $input; $networkInput['bir'] = ['ok' => false, 'reason' => 'transport', 'http' => 502];
    $one = birMonitorEvaluate($networkInput, $state, $now, $config);
    $two = birMonitorEvaluate($networkInput, $one['state'], $now + 300, $config);
    $assert(!isset($one['issues']['bir_unavailable']) && isset($two['issues']['bir_unavailable']), 'two public failures required');
    $assert(!$one['healthy'], 'first network failure stays pending, not healthy');
    $assert($two['notice'] === 'warning', 'repeat failure warns');
    $sent = birMonitorApplyMail($two, true, $now + 300);
    $again = birMonitorEvaluate($networkInput, $sent, $now + 301, $config);
    $assert($again['notice'] === null, 'duplicate warning suppressed');
    $recovered = birMonitorEvaluate($input, $sent, $now + 302, $config);
    $assert($recovered['notice'] === 'recovery', 'one recovery follows delivered warning');
    $clear = birMonitorApplyMail($recovered, true, $now + 302);
    $assert(birMonitorEvaluate($input, $clear, $now + 303, $config)['notice'] === null, 'recovery is not repeated');
    $previous = $state; $previous['notifiedCodes'] = ['refresh_failures']; $previous['lastSentAt'] = $now;
    $assert(birMonitorEvaluate($networkInput, $previous, $now + 1, $config)['notice'] === null, 'pending endpoint failure prevents false recovery');
    $failed = birMonitorApplyMail($two, false, $now + 300);
    $assert(!$failed['notifiedCodes'] && $failed['mailFailed'], 'mail rejection not recorded as delivery');
    $assert(birMonitorEvaluate($networkInput, $failed, $now + 301, $config)['notice'] === null, 'mail retry backoff honored');
    $assert(birMonitorEvaluate($networkInput, $failed, $now + 1200, $config)['notice'] === 'warning', 'failed mail is retried');
    $workerInput = $input; $workerInput['status'] = '{"ok":false,"failures":3,"error":"SECRET-DO-NOT-EMAIL"}';
    $worker = birMonitorEvaluate($workerInput, $state, $now, $config);
    $assert(isset($worker['issues']['refresh_failures']), 'three refresh failures warn');
    $assert(strpos(birMonitorMessage($worker, $now)['body'], 'SECRET') === false, 'raw errors excluded from email');
    $workerWarned = birMonitorApplyMail($worker, true, $now);
    foreach ([1, 2] as $failures) {
        $workerInput['status'] = json_encode(['ok' => false, 'failures' => $failures]);
        $stillFailed = birMonitorEvaluate($workerInput, $workerWarned, $now + 1, $config);
        $assert(!$stillFailed['healthy'] && $stillFailed['notice'] === null, 'failed worker with ' . $failures . ' failures does not report recovery');
        $assert(!$stillFailed['issues'] && $stillFailed['state']['notifiedCodes'] === ['refresh_failures'], 'subthreshold failure preserves warning threshold and notification history');
        $quietFailure = birMonitorEvaluate($workerInput, $state, $now + 1, $config);
        $assert(!$quietFailure['healthy'] && !$quietFailure['issues'] && $quietFailure['notice'] === null, 'subthreshold worker failure stays pending without sending a new warning');
    }
    $workerRecovered = birMonitorEvaluate($input, $workerWarned, $now + 2, $config);
    $assert($workerRecovered['healthy'] && $workerRecovered['notice'] === 'recovery', 'successful worker and healthy delivery allow recovery');
    $workerClear = birMonitorApplyMail($workerRecovered, true, $now + 2);
    $assert(birMonitorEvaluate($input, $workerClear, $now + 3, $config)['notice'] === null, 'worker recovery sends only once');
    $sizeConfig = $config; $sizeConfig['warnBytes'] = strlen($body);
    $assert(isset(birMonitorEvaluate($input, $state, $now, $sizeConfig)['issues']['size_growth']), 'size warning inclusive threshold');
    $sizeConfig['maxBytes'] = strlen($body) - 1;
    $assert(!birMonitorSnapshot($body, $now, $sizeConfig)['valid'], 'maximum decoded bytes enforced');
    $bad = $input; $bad['bir']['body'] = '{}';
    $assert(isset(birMonitorEvaluate($bad, $state, $now, $config)['issues']['bir_inventory_invalid']), 'invalid public JSON warns immediately');
    $assert(!isset($healthy['issues']['bir_oversize']), 'healthy response is not oversized');
    $missingStatus = $input; $missingStatus['status'] = '{';
    $statusOne = birMonitorEvaluate($missingStatus, $state, $now, $config);
    $statusTwo = birMonitorEvaluate($missingStatus, $statusOne['state'], $now + 300, $config);
    $assert(!isset($statusOne['issues']['worker_status_missing']) && isset($statusTwo['issues']['worker_status_missing']), 'status replacement read gets one retry');
    $assert(birMonitorEvaluate($input, $statusOne['state'], $now + 1, $config)['healthy'], 'status read recovers without warning');
    echo 'PASS: ' . $count . " isolated monitor tests; no network, mail or state writes.\n";
    return 0;
}

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
if (!defined('BIR_MONITOR_LIBRARY_ONLY')) {
    try { exit(birMonitorRun(array_slice($argv, 1))); }
    catch (Throwable $error) { fwrite(STDERR, 'BIR monitor execution failed: ' . $error->getMessage() . "\n"); exit(2); }
}

