import {describe,it,expect} from 'vitest';
import {trainingSummary,trainingPhase} from '@/domain/training-summary';

describe('Training module progress',()=>{
  it('keeps unassigned work outside the assigned workload',()=>{
    expect(trainingSummary([undefined,'NOT_STARTED','IN_PROGRESS','COMPLETED','OBSERVED','CERTIFIED']))
      .toEqual({assigned:5,finished:3,open:2,certified:1,unassigned:1});
  });
  it('distinguishes no assignment from a fresh assignment',()=>{
    expect(trainingPhase()).toBe('unassigned');
    expect(trainingPhase('NOT_STARTED')).toBe('open');
    expect(trainingSummary([undefined,undefined])).toMatchObject({assigned:0,open:0,finished:0,unassigned:2});
  });
  it('does not imply certification from self completion or observation',()=>{
    expect(trainingSummary(['OBSERVED','COMPLETED'])).toMatchObject({finished:2,certified:0});
  });
});
