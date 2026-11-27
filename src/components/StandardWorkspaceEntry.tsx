'use client';
import type {ReactNode} from 'react';
import StandardHouseRuntime from './StandardHouseRuntime';
import {primeStandardHouseRuntime} from './standard-house-runtime-loader';

// Announce the existing code in this route's document entry. This does not mount
// another provider or read records; the single Root workspace remains its owner.
primeStandardHouseRuntime(StandardHouseRuntime);
export default function StandardWorkspaceEntry({children}:{children:ReactNode}){return children;}
