import { describe, expect, it } from 'vitest';
import { verdictOf } from '../src';

describe('verdictOf', () => {
  it('a failed check is red and names the blockers', () => {
    expect(verdictOf({ score: 70, passed: false, blockers: 1, threshold: 70 })).toEqual({
      tone: 'bad',
      failed: true,
      reason: 'blocker',
      label: 'Check failed · 1 blocker',
    });
    expect(verdictOf({ score: 40, passed: false, blockers: 2 }).label).toBe('Check failed · 2 blockers');
  });

  it('a failed check without blockers names the threshold', () => {
    expect(verdictOf({ score: 72, passed: false, blockers: 0, threshold: 75 })).toEqual({
      tone: 'bad',
      failed: true,
      reason: 'score',
      label: 'Check failed · below 75',
    });
  });

  it('a failed check at or above the threshold can only be a blocker', () => {
    expect(verdictOf({ score: 88, passed: false, threshold: 70 })).toEqual({
      tone: 'bad',
      failed: true,
      reason: 'blocker',
      label: 'Check failed',
    });
  });

  it('a failed check with nothing else to go on says only that', () => {
    expect(verdictOf({ score: 88, passed: false })).toEqual({
      tone: 'bad',
      failed: true,
      reason: null,
      label: 'Check failed',
    });
  });

  it('a passing PR uses the score words and is at worst amber', () => {
    expect(verdictOf({ score: 95, passed: true })).toEqual({
      tone: 'good',
      failed: false,
      reason: null,
      label: 'Good to merge',
    });
    expect(verdictOf({ score: 80, passed: true }).tone).toBe('warn');
    // Threshold 50: a passing 60 reads "Changes needed" in amber.
    expect(verdictOf({ score: 60, passed: true, blockers: 0, threshold: 50 })).toEqual({
      tone: 'warn',
      failed: false,
      reason: null,
      label: 'Changes needed',
    });
  });

  it('a green 95 with a failed custom check fails without changing the tone', () => {
    expect(verdictOf({ score: 95, passed: true, checkPassed: false })).toEqual({
      tone: 'good',
      failed: true,
      reason: 'custom_check',
      label: 'Check failed · custom check',
    });
  });

  it('a passing custom check changes nothing', () => {
    expect(verdictOf({ score: 95, passed: true, checkPassed: true })).toEqual(
      verdictOf({ score: 95, passed: true }),
    );
  });

  it('without a verdict the score alone decides the tone', () => {
    expect(verdictOf({ score: 60, passed: null }).tone).toBe('bad');
  });

  it('no score has no tone and no reason', () => {
    expect(verdictOf({ score: null, passed: null })).toEqual({
      tone: 'none',
      failed: false,
      reason: null,
      label: 'No score',
    });
  });
});
