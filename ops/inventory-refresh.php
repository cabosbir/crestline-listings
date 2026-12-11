<?php
// CLI-only. Refreshes public inventory; no provider credentials live here.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
ini_set('serialize_precision', '-1');
const BIR_INVENTORY_BYTES = 12000000;
const BIR_INVENTORY_ROWS = 20000;
const BIR_REFRESH_INTERVAL = 300;
const BIR_PAGE_SPACING = 5.0;
const BIR_HISTORY_RECORDS = 288;

final class BirInventoryFailure extends RuntimeException {
    public $reason;
    public function __construct($reason, $message) { parent::__construct($message); $this->reason = $reason; }
}
function birFail($reason, $message) { throw new BirInventoryFailure($reason, $message); }
function birStatusGate(array $previous, int $now): int {
    $gate = is_numeric($previous['nextAttemptAt'] ?? null) ? (int)$previous['nextAttemptAt'] : 0;
    if (($previous['ok'] ?? false) === true) {
        $stamp = strtotime($previous['startedAt'] ?? $previous['inventoryAt'] ?? '') ?: 0;
        $gate = max($gate, $stamp + BIR_REFRESH_INTERVAL);
    }
    return max(0, $gate - $now);
}
function birFailureDelay(array $previous, array $diagnostic, string $reason): int {
    $failures = min(10, max(0, (int)($previous['failures'] ?? 0)));
    $delay = min(300, 30 * (2 ** $failures));
    if (($diagnostic['http'] ?? 0) === 429 || in_array($reason, ['total-changed', 'manifest-count-mismatch', 'manifest-key-mismatch'], true)) {
        $delay = max(300, $delay);
    }
    return max($delay, (int)($diagnostic['retryAfter'] ?? 0));
}
function birHttpPage(string $mode, ?string $cursor): array {
    $body = ''; $retryAfter = 0; $exceeded = false;
    $url = 'https://www.bircabo.com/api/search-pilot?mode=' . $mode;
    if ($cursor !== null) { $url .= '&cursor=' . rawurlencode($cursor); }
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => 40,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_HTTPHEADER => ['Accept: application/json'],
        CURLOPT_HEADERFUNCTION => function ($handle, $header) use (&$retryAfter) {
            if (preg_match('/^Retry-After:\s*(.+)$/i', trim($header), $match)) {
                $value = trim($match[1]);
                $seconds = ctype_digit($value) ? (int)$value : ((strtotime($value) ?: time()) - time());
                $retryAfter = max($retryAfter, max(0, min(86400, $seconds)));
            }
            return strlen($header);
        },
        CURLOPT_WRITEFUNCTION => function ($handle, $chunk) use (&$body, &$exceeded) {
            if (strlen($body) + strlen($chunk) > BIR_INVENTORY_BYTES) { $exceeded = true; return 0; }
            $body .= $chunk; return strlen($chunk);
        }
    ]);
    $ok = curl_exec($curl); $http = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE); curl_close($curl);
    return ['ok' => $ok, 'http' => $http, 'retryAfter' => $retryAfter, 'body' => $body, 'exceeded' => $exceeded];
}
// Injected clock/loader/sleeper allow all regression tests to run without network or files.
function birCollectPhase(string $mode, callable $load, callable $clock, callable $sleep, float $started, &$lastCall, array &$diagnostic): array {
    $rows = []; $keys = []; $cursors = []; $total = null; $received = 0; $cursor = null; $pages = 0;
    $phase = $mode === 'inventory' ? 'inventory' : 'manifest';
    do {
        if ($lastCall !== null) {
            $wait = BIR_PAGE_SPACING - ($clock() - $lastCall);
            if ($wait > 0) { $sleep($wait); }
        }
        if ($clock() - $started >= 150) { birFail('page-deadline', 'Inventory page deadline exceeded'); }
        $lastCall = $clock();
        $response = $load($mode, $cursor);
        $pages++;
        $diagnostic['phase'] = $phase;
        $diagnostic['pages']++;
        $diagnostic['http'] = (int)($response['http'] ?? 0);
        $diagnostic['retryAfter'] = max($diagnostic['retryAfter'], max(0, min(86400, (int)($response['retryAfter'] ?? 0))));
        $diagnostic['elapsedMs'] = (int)round(($clock() - $started) * 1000);
        $diagnostic[$phase] = ['expected' => $total, 'received' => $received, 'unique' => count($keys), 'pages' => $pages];
        $body = $response['body'] ?? '';
        if (($response['exceeded'] ?? false) === true || !is_string($body) || strlen($body) > BIR_INVENTORY_BYTES) { birFail('page-size', 'Inventory page exceeds safe size'); }
        if (($response['ok'] ?? false) !== true || $diagnostic['http'] !== 200) { birFail('http', 'Feed unavailable: HTTP ' . $diagnostic['http']); }
        try { $page = json_decode($body, true, 512, JSON_THROW_ON_ERROR); }
        catch (Throwable $error) { birFail('invalid-json', 'Inventory page is not valid JSON'); }
        if (!is_array($page) || !is_int($page['total'] ?? null) || $page['total'] < 0 || $page['total'] > BIR_INVENTORY_ROWS ||
            !is_int($page['received'] ?? null) || $page['received'] < 0 || !is_array($page['results'] ?? null) || count($page['results']) !== $page['received']) {
            birFail('invalid-page', 'Inventory page has invalid counts');
        }
        if ($total !== null && $page['total'] !== $total) { $diagnostic[$phase]['observedTotal'] = $page['total']; birFail('total-changed', 'Inventory total changed between pages'); }
        $total = $page['total']; $received += $page['received'];
        if ($received > BIR_INVENTORY_ROWS) { birFail('row-limit', 'Inventory exceeds safe row count'); }
        foreach ($page['results'] as $row) {
            $key = is_array($row) ? ($row['ListingKey'] ?? null) : null;
            if (!is_string($key) || !preg_match('/^[0-9]{1,40}$/D', $key) || isset($keys['k:' . $key]) ||
                ($row['StandardStatus'] ?? '') !== 'Active' || ($row['InternetEntireListingDisplayYN'] ?? true) === false ||
                ($row['PropertyType'] ?? '') === 'Reservations Only') {
                birFail('invalid-listing', 'Invalid, repeated or nonpublic listing');
            }
            $keys['k:' . $key] = true;
            if ($phase === 'inventory') {
                if (!is_int($row['BIRAmenities'] ?? null) || $row['BIRAmenities'] < 0 || $row['BIRAmenities'] > 15) {
                    birFail('invalid-amenities', 'Inventory amenity data is incomplete or invalid');
                }
                $rows[] = $row;
            }
        }
        $diagnostic[$phase] = ['expected' => $total, 'received' => $received, 'unique' => count($keys), 'pages' => $pages];
        $cursor = $page['next'] ?? null;
        if ($cursor !== null) {
            if (!is_string($cursor) || $cursor === '' || strlen($cursor) > 12000 || isset($cursors[$cursor]) || !$page['received'] || count($cursors) >= 199) {
                birFail('invalid-continuation', 'Invalid inventory continuation');
            }
            $cursors[$cursor] = true;
        }
    } while ($cursor !== null);
    if ($clock() - $started > 190) { birFail('generation-deadline', 'Inventory generation exceeded 190 seconds'); }
    return ['rows' => $rows, 'keys' => $keys, 'total' => $total, 'received' => $received];
}
function birCollectInventory(callable $load, callable $clock, callable $sleep, array &$diagnostic): array {
    $started = $clock(); $lastCall = null;
    $diagnostic = ['phase' => 'inventory', 'pages' => 0, 'elapsedMs' => 0, 'http' => 0, 'retryAfter' => 0, 'verification' => 'provider-count'];
    $full = birCollectPhase('inventory', $load, $clock, $sleep, $started, $lastCall, $diagnostic);
    $total = $full['total'];
    if ($full['received'] !== $total || count($full['keys']) !== $total) {
        // Never infer completeness from a larger/smaller result set alone. A second,
        // lightweight public-key traversal must itself validate and match every key.
        $manifest = birCollectPhase('inventory-keys', $load, $clock, $sleep, $started, $lastCall, $diagnostic);
        if ($manifest['received'] !== $manifest['total'] || count($manifest['keys']) !== $manifest['total']) {
            birFail('manifest-count-mismatch', 'Independent inventory manifest has inconsistent counts');
        }
        if (count($full['keys']) !== count($manifest['keys']) || array_diff_key($full['keys'], $manifest['keys']) || array_diff_key($manifest['keys'], $full['keys'])) {
            birFail('manifest-key-mismatch', 'Independent inventory manifest does not match every candidate listing');
        }
        $total = $manifest['total'];
        $diagnostic['verification'] = 'independent-key-manifest';
    }
    if ($clock() - $started > 190) { birFail('generation-deadline', 'Inventory generation exceeded 190 seconds'); }
    $diagnostic['elapsedMs'] = (int)round(($clock() - $started) * 1000);
    return ['results' => $full['rows'], 'total' => $total, 'complete' => true, 'fetchedAt' => gmdate('c', (int)$started)];
}
function birEncodeInventory(array $data): string {
    try { $body = json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE); }
    catch (Throwable $error) { birFail('invalid-output', 'Inventory could not be encoded'); }
    if (strlen($body) > BIR_INVENTORY_BYTES) { birFail('snapshot-size', 'Inventory exceeds safe size'); }
    return $body;
}
function birAtomicWrite(string $path, string $body): void {
    $temporary = tempnam(dirname($path), 'inventory-');
    try {
        if (!$temporary || file_put_contents($temporary, $body) !== strlen($body) || !chmod($temporary, 0600) || !rename($temporary, $path)) {
            birFail('storage-write', 'Could not save inventory state');
        }
        $temporary = null;
    } finally { if ($temporary && is_file($temporary)) { unlink($temporary); } }
}
// Explicit allowlist: never retain listing data, provider URLs, credentials or raw errors.
function birHistoryRecord(array $status): array {
    $record = array_intersect_key($status, array_flip(['ok', 'refreshedAt', 'startedAt', 'inventoryAt', 'attemptedAt', 'total', 'reason', 'failures', 'nextAttemptAt']));
    $diagnostic = is_array($status['diagnostic'] ?? null) ? $status['diagnostic'] : [];
    $record['diagnostic'] = array_intersect_key($diagnostic, array_flip(['phase', 'pages', 'elapsedMs', 'http', 'retryAfter', 'verification']));
    foreach (['inventory', 'manifest'] as $phase) {
        if (is_array($diagnostic[$phase] ?? null)) {
            $record['diagnostic'][$phase] = array_intersect_key($diagnostic[$phase], array_flip(['expected', 'received', 'unique', 'pages', 'observedTotal']));
        }
    }
    return $record;
}
function birHistoryBody(array $history, array $status): string {
    $history = array_map('birHistoryRecord', array_values(array_filter($history, 'is_array')));
    $history[] = birHistoryRecord($status);
    return json_encode(array_slice($history, -BIR_HISTORY_RECORDS), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
}
function birRecordAttempt(string $directory, array $status, ?callable $read = null, ?callable $write = null): bool {
    // Logging must never turn a successfully published snapshot into a failed refresh.
    try {
        $path = $directory . '/history.json';
        $read = $read ?? function ($path) { return is_file($path) && filesize($path) <= 1048576 ? @file_get_contents($path) : '[]'; };
        $write = $write ?? 'birAtomicWrite';
        $history = json_decode($read($path), true);
        $write($path, birHistoryBody(is_array($history) ? $history : [], $status));
        return true;
    } catch (Throwable $error) { return false; }
}
function birSelfTest(): int {
    $passed = 0;
    $assert = function ($value, $message) { if (!$value) { throw new RuntimeException('Self-test failed: ' . $message); } };
    $row = function ($key, $changes = []) { return array_merge(['ListingKey' => (string)$key, 'StandardStatus' => 'Active', 'InternetEntireListingDisplayYN' => true, 'BIRAmenities' => 0], $changes); };
    $page = function ($rows, $total, $next = null) { return ['ok' => true, 'http' => 200, 'retryAfter' => 0, 'body' => json_encode(['results' => $rows, 'total' => $total, 'received' => count($rows), 'next' => $next])]; };
    $run = function ($responses, $durations = []) {
        $now = 1700000000.0; $index = 0; $calls = []; $diag = [];
        $clock = function () use (&$now) { return $now; };
        $sleep = function ($seconds) use (&$now) { $now += $seconds; };
        $load = function ($mode, $cursor) use (&$now, &$index, &$calls, $responses, $durations) {
            $calls[] = [$mode, $cursor, $now];
            $now += $durations[$index] ?? 0.1;
            if (!isset($responses[$index])) { throw new RuntimeException('Unexpected fixture request'); }
            return $responses[$index++];
        };
        try { $data = birCollectInventory($load, $clock, $sleep, $diag); return ['data' => $data, 'diag' => $diag, 'calls' => $calls]; }
        catch (BirInventoryFailure $error) { return ['error' => $error->reason, 'diag' => $diag, 'calls' => $calls]; }
    };
    $test = function ($name, $check) use (&$passed) { $check(); $passed++; echo 'PASS ' . $name . PHP_EOL; };
    $test('stable complete traversal and request pacing', function () use ($run, $page, $row, $assert) {
        $r = $run([$page([$row(1)], 2, 'next'), $page([$row(2)], 2)]);
        $assert(($r['data']['total'] ?? null) === 2 && count($r['calls']) === 2, 'stable data');
        $assert($r['calls'][1][2] - $r['calls'][0][2] >= 5, 'page spacing');
    });
    $test('stale provider total accepted only with exact independent manifest', function () use ($run, $page, $row, $assert) {
        $r = $run([$page([$row(1), $row(2)], 1), $page([$row(2), $row(1)], 2)]);
        $assert(($r['data']['total'] ?? null) === 2 && count($r['data']['results']) === 2 && $r['diag']['verification'] === 'independent-key-manifest', 'exact keys');
        $assert($r['calls'][1][0] === 'inventory-keys' && $r['calls'][1][2] - $r['calls'][0][2] >= 5, 'manifest mode and spacing');
    });
    $test('manifest missing key rejects candidate', function () use ($run, $page, $row, $assert) { $assert(($run([$page([$row(1), $row(2)], 1), $page([$row(1)], 1)])['error'] ?? '') === 'manifest-key-mismatch', 'missing key'); });
    $test('same-size different manifest keys reject candidate', function () use ($run, $page, $row, $assert) { $assert(($run([$page([$row(1), $row(2)], 1), $page([$row(1), $row(3)], 2)])['error'] ?? '') === 'manifest-key-mismatch', 'different key'); });
    $test('manifest count mismatch rejects candidate', function () use ($run, $page, $row, $assert) { $assert(($run([$page([$row(1), $row(2)], 1), $page([$row(1), $row(2)], 1)])['error'] ?? '') === 'manifest-count-mismatch', 'manifest count'); });
    $test('validated manifest retains original candidate rows and timestamp', function () use ($run, $page, $row, $assert) { $r = $run([$page([$row(1, ['ListPrice' => 499000])], 2), $page([$row(1)], 1)], [10.0, 10.0]); $assert(($r['data']['results'][0]['ListPrice'] ?? null) === 499000 && ($r['data']['fetchedAt'] ?? '') === gmdate('c', 1700000000), 'original rows/timestamp'); });
    $test('nonpublic manifest key rejected', function () use ($run, $page, $row, $assert) { $r = $run([$page([$row(1)], 2), $page([$row(1, ['InternetEntireListingDisplayYN' => false])], 1)]); $assert(($r['error'] ?? '') === 'invalid-listing', 'nonpublic manifest'); });
    foreach (['duplicate' => [$row(1), $row(1)], 'private' => [$row(1, ['InternetEntireListingDisplayYN' => false])], 'inactive' => [$row(1, ['StandardStatus' => 'Closed'])], 'reservations' => [$row(1, ['PropertyType' => 'Reservations Only'])], 'missing-key' => [$row('')]] as $name => $rows) {
        $test($name . ' listing rejected', function () use ($run, $page, $rows, $assert) { $assert(($run([$page($rows, count($rows))])['error'] ?? '') === 'invalid-listing', 'invalid listing'); });
    }
    $test('count change between pages rejects without manifest retry', function () use ($run, $page, $row, $assert) { $r = $run([$page([$row(1)], 2, 'next'), $page([$row(2)], 3)]); $assert(($r['error'] ?? '') === 'total-changed' && count($r['calls']) === 2, 'count changed'); });
    $test('429 preserves retry interval and has no immediate retry', function () use ($run, $assert) { $r = $run([['ok' => true, 'http' => 429, 'retryAfter' => 420, 'body' => '{}']]); $assert(($r['error'] ?? '') === 'http' && count($r['calls']) === 1 && birFailureDelay([], $r['diag'], $r['error']) === 420, '429 cooldown'); });
    $test('429 without header uses five-minute cooldown', function () use ($assert) { $assert(birFailureDelay([], ['http' => 429], 'http') === 300, '429 default'); });
    $test('failed mismatches wait five minutes', function () use ($assert) { $assert(birFailureDelay([], [], 'manifest-key-mismatch') === 300 && birFailureDelay([], [], 'total-changed') === 300, 'mismatch cooldown'); });
    $test('existing exponential backoff retained', function () use ($assert) { $assert(birFailureDelay(['failures' => 2], [], 'http') === 120 && birFailureDelay(['failures' => 9], [], 'http') === 300, 'backoff'); });
    $test('190-second generation bound retained', function () use ($run, $page, $row, $assert) { $assert(($run([$page([$row(1)], 1)], [190.1]))['error'] === 'generation-deadline', 'generation timeout'); });
    $test('150-second before-page bound retained', function () use ($run, $page, $row, $assert) { $r = $run([$page([$row(1)], 2, 'next')], [150.0]); $assert(($r['error'] ?? '') === 'page-deadline' && count($r['calls']) === 1, 'page deadline'); });
    $test('12MB response cap retained', function () use ($run, $assert) { $r = $run([['ok' => true, 'http' => 200, 'body' => str_repeat('x', BIR_INVENTORY_BYTES + 1)]]); $assert(($r['error'] ?? '') === 'page-size', 'response cap'); });
    $test('transport byte cap classified separately from HTTP failure', function () use ($run, $assert) { $r = $run([['ok' => false, 'http' => 200, 'body' => '', 'exceeded' => true]]); $assert(($r['error'] ?? '') === 'page-size', 'transport cap'); });
    $test('12MB completed snapshot cap retained', function () use ($assert) { try { birEncodeInventory(['padding' => str_repeat('x', BIR_INVENTORY_BYTES)]); $assert(false, 'snapshot cap missing'); } catch (BirInventoryFailure $e) { $assert($e->reason === 'snapshot-size', 'snapshot cap'); } });
    $test('five-minute success gate uses original start', function () use ($assert) { $old = ['ok' => true, 'inventoryAt' => gmdate('c', 1000)]; $assert(birStatusGate($old, 1060) === 240 && birStatusGate($old, 1300) === 0, 'five-minute gate'); });
    $test('durable provider cooldown outranks success cadence', function () use ($assert) { $assert(birStatusGate(['ok' => false, 'nextAttemptAt' => 1600], 1100) === 500, 'durable cooldown'); });
    $test('repeated continuation rejected', function () use ($run, $page, $row, $assert) { $r = $run([$page([$row(1)], 3, 'same'), $page([$row(2)], 3, 'same')]); $assert(($r['error'] ?? '') === 'invalid-continuation', 'repeated cursor'); });
    $test('manifest pagewise count changes rejected', function () use ($run, $page, $row, $assert) { $r = $run([$page([$row(1), $row(2)], 1), $page([$row(1)], 2, 'next'), $page([$row(2)], 3)]); $assert(($r['error'] ?? '') === 'total-changed', 'manifest changed'); });
    $test('stable empty inventory validates without extra query', function () use ($run, $page, $assert) { $r = $run([$page([], 0)]); $assert(($r['data']['total'] ?? null) === 0 && count($r['calls']) === 1, 'empty'); });
    foreach ([null, -1, 16, '1', 1.5, true] as $invalidMask) {
        $test('invalid amenity mask rejected ' . json_encode($invalidMask), function () use ($run, $page, $row, $assert, $invalidMask) {
            $r = $run([$page([$row(1, ['BIRAmenities' => $invalidMask])], 1)]);
            $assert(($r['error'] ?? '') === 'invalid-amenities', 'invalid amenity mask accepted');
        });
    }
    $test('all sixteen amenity combinations preserved', function () use ($run, $page, $row, $assert) {
        $rows = []; for ($i = 0; $i <= 15; $i++) { $rows[] = $row($i + 1, ['BIRAmenities' => $i]); }
        $r = $run([$page($rows, 16)]); $assert(($r['data']['results'] ?? null) === $rows, 'amenity masks changed');
    });
    $test('key manifest does not require amenities', function () use ($run, $page, $row, $assert) {
        $key = $row(1); unset($key['BIRAmenities']);
        $r = $run([$page([$row(1)], 2), $page([$key], 1)]);
        $assert(($r['data']['total'] ?? null) === 1, 'manifest incorrectly needs amenities');
    });
    $test('slow request incurs no unnecessary additional pacing', function () use ($run, $page, $row, $assert) {
        $r = $run([$page([$row(1)], 2, 'next'), $page([$row(2)], 2)], [7.0, 1.0]);
        $assert($r['calls'][1][2] - $r['calls'][0][2] === 7.0, 'slow request double waited');
    });
    $test('history is bounded and metadata only', function () use ($assert) {
        $history = []; for ($i = 0; $i < 300; $i++) { $history[] = ['total' => $i, 'secret' => 'private']; }
        $body = birHistoryBody($history, ['ok' => false, 'reason' => 'http', 'error' => 'secret provider URL', 'results' => ['private'], 'diagnostic' => ['http' => 429, 'raw' => 'private', 'inventory' => ['received' => 1000, 'url' => 'private']]]);
        $records = json_decode($body, true);
        $assert(count($records) === 288 && $records[0]['total'] === 13, 'history retention');
        $assert(strpos($body, 'private') === false && strpos($body, 'secret') === false && $records[287]['diagnostic']['http'] === 429, 'history privacy');
    });
    $test('history write failure cannot fail refresh', function () use ($assert) {
        $assert(birRecordAttempt('/unused', ['ok' => true], function () { return '[]'; }, function () { throw new RuntimeException('disk full'); }) === false, 'history write escaped');
    });
    $test('history handles damaged prior log', function () use ($assert) {
        $written = null;
        $ok = birRecordAttempt('/unused', ['ok' => true], function () { return 'invalid'; }, function ($path, $body) use (&$written) { $written = json_decode($body, true); });
        $assert($ok && count($written) === 1 && $written[0]['ok'] === true, 'damaged history blocked refresh');
    });
    echo $passed . ' isolated tests passed; no network, mail or production state writes.' . PHP_EOL;
    return 0;
}
if (in_array('--self-test', $argv, true)) { exit(birSelfTest()); }
$dryRun = in_array('--dry-run', $argv, true);
if (array_diff(array_slice($argv, 1), ['--dry-run'])) { fwrite(STDERR, "Only --dry-run or --self-test are supported.\n"); exit(2); }
$directory = '/home/bircab5/bir-inventory-cache';
if (!is_dir($directory) && ($dryRun || !mkdir($directory, 0700, true))) { fwrite(STDERR, "Inventory directory unavailable.\n"); exit(1); }
// Dry runs use the same existing lock and cooldown, but do not create or change production files.
$lock = @fopen($directory . '/refresh.lock', $dryRun ? 'r' : 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) { if ($dryRun) { echo "Dry run skipped: scheduled refresh holds the lock.\n"; } exit(0); }
$previous = json_decode(@file_get_contents($directory . '/status.json'), true);
if (!is_array($previous)) { $previous = []; }
$wait = birStatusGate($previous, time());
if ($wait > 0) { if ($dryRun) { echo 'Dry run skipped: cooldown/cadence active for ' . $wait . " seconds.\n"; } flock($lock, LOCK_UN); fclose($lock); exit(0); }
$diagnostic = []; $exitCode = 0;
try {
    $data = birCollectInventory('birHttpPage', function () { return microtime(true); }, function ($seconds) { usleep((int)ceil($seconds * 1000000)); }, $diagnostic);
    $body = birEncodeInventory($data);
    $status = ['ok' => true, 'refreshedAt' => gmdate('c'), 'startedAt' => $data['fetchedAt'], 'inventoryAt' => $data['fetchedAt'], 'total' => $data['total'], 'nextAttemptAt' => strtotime($data['fetchedAt']) + BIR_REFRESH_INTERVAL, 'diagnostic' => $diagnostic];
    if (!$dryRun) {
        birAtomicWrite($directory . '/snapshot.json', $body);
        birAtomicWrite($directory . '/status.json', json_encode($status, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }
    echo ($dryRun ? 'Dry run validated; production unchanged: ' : 'Inventory saved: ') . json_encode($status, JSON_UNESCAPED_SLASHES) . PHP_EOL;
} catch (Throwable $error) {
    $reason = $error instanceof BirInventoryFailure ? $error->reason : 'unexpected';
    $message = $error instanceof BirInventoryFailure ? $error->getMessage() : 'Inventory refresh failed unexpectedly';
    $failures = min(10, max(0, (int)($previous['failures'] ?? 0)));
    $status = ['ok' => false, 'attemptedAt' => gmdate('c'), 'error' => $message, 'reason' => $reason, 'failures' => $failures + 1, 'nextAttemptAt' => time() + birFailureDelay($previous, $diagnostic, $reason), 'diagnostic' => $diagnostic];
    if (!$dryRun) { birAtomicWrite($directory . '/status.json', json_encode($status, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)); }
    fwrite(STDERR, ($dryRun ? 'Dry run rejected; production unchanged: ' : 'Inventory refresh failed; previous snapshot preserved: ') . json_encode($status, JSON_UNESCAPED_SLASHES) . PHP_EOL);
    $exitCode = 1;
} finally {
    if (!$dryRun && isset($status) && !birRecordAttempt($directory, $status)) { fwrite(STDERR, "Attempt history unavailable; inventory outcome unchanged.\n"); }
    flock($lock, LOCK_UN); fclose($lock);
}
exit($exitCode);