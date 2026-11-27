'use client';
import StandardHouseRuntime from './StandardHouseRuntime';
import {primeStandardHouseRuntime} from './standard-house-runtime-loader';

// Existing client page entries announce the normal workspace in the initial
// route asset graph. Code only: the root still owns its single provider tree.
primeStandardHouseRuntime(StandardHouseRuntime);
