import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {ActorSnapshot} from '@/components/ActorSnapshot';
import type {HumanActorAttribution} from '@/domain/human-attribution';

const original:HumanActorAttribution={actorUserId:'auth-A',actorPersonId:'person-A',actorName:'Original Alex',actorUserCode:'35',actorRole:'Reception'};
describe('saved human attribution presentation',()=>{
 it('shows A’s stored snapshot even when a later caller supplies B’s current name',()=>{const html=renderToStaticMarkup(<ActorSnapshot actor={original} name="New holder B" code="35"/>);expect(html).toContain('Original Alex');expect(html).not.toContain('New holder B');expect(html).not.toContain('Legacy attribution');});
 it('labels an older name-only action without assigning it to a current identity',()=>{const html=renderToStaticMarkup(<ActorSnapshot name="Alex"/>);expect(html).toContain('Alex');expect(html).toContain('Legacy attribution');expect(html).not.toContain('auth-');});
 it('labels a legacy code-only action without finding the current holder',()=>{const html=renderToStaticMarkup(<ActorSnapshot code="35"/>);expect(html).toContain('User 35');expect(html).toContain('Legacy code snapshot');});
 it('supports the snapshot of an Auth-only operator',()=>{const {actorPersonId:_,...authOnly}=original;expect(renderToStaticMarkup(<ActorSnapshot actor={authOnly}/>)).toContain('Original Alex');});
});
