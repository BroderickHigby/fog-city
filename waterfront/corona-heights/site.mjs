// What stops a car on Corona Heights: its chert.
import data from './hill.json' with { type: 'json' };
import { rockColliders as hillRocks } from '../wild-hill/site.mjs';

export const rockColliders = () => hillRocks('corona-heights', data.rocks);
