import {getCache} from '@vercel/functions';
import {createAmenityHandler} from '../lib/amenity-handler.mjs';
export {createAmenityHandler} from '../lib/amenity-handler.mjs';
export default createAmenityHandler({sharedFactory:getCache});
