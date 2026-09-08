import {describe,it,expect} from 'vitest';
import {requirementJson} from '@/server/requirement-json';
describe('persisted Requirement JSON equality',()=>{
 it('ignores nested object order and omitted optional fields only',()=>{
  expect(requirementJson({verification:{result:'VERIFIED',verifiedBy:'A'},optional:undefined})).toBe(requirementJson({verification:{verifiedBy:'A',result:'VERIFIED'}}));
 });
 it.each(['result','verifiedBy','verifiedAt','reason'])('retains a changed verification %s',field=>{
  const original={result:'VERIFIED',verifiedBy:'A',verifiedAt:'2026-09-08T12:00:00Z',reason:'Evidence'};
  expect(requirementJson(original)).not.toBe(requirementJson({...original,[field]:'changed'}));
 });
 it('preserves array order, null, and all policy/evidence values',()=>{
  expect(requirementJson(['A','B'])).not.toBe(requirementJson(['B','A']));
  expect(requirementJson({evidence:null})).not.toBe(requirementJson({}));
  expect(requirementJson({independentVerification:true})).not.toBe(requirementJson({independentVerification:false}));
 });
});
