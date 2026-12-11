import {storedSnapshot} from './search-pilot.js';
import {createStoredAmenityHandler} from '../lib/stored-amenity-handler.mjs';
export {createStoredAmenityHandler} from '../lib/stored-amenity-handler.mjs';
export default createStoredAmenityHandler({loadSnapshot:()=>storedSnapshot()});