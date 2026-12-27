import { describe, expect, it } from 'vitest';
import { evaluatePrimaryOrderTransition, primaryOrderCanCreateInvoice, primaryOrderIsTerminal, type PrimaryOrderWorkflowInput } from './primaryOrderWorkflow';
const stages = [{ stageId: 'stage-alpha', allowedActorRoles: ['role-alpha'] }, { stageId: 'stage-beta', allowedActorRoles: ['role-beta'] }];
const input = (overrides: Partial<PrimaryOrderWorkflowInput> = {}): PrimaryOrderWorkflowInput => ({
 currentStatus: 'pending_review', currentStageIndex: 0, stages, action: 'approve', actorRole: 'role-alpha', cancellationPermitted: false, ...overrides,
});
describe('Primary configurable order workflow', () => {
 it('fails closed when no approval stages are configured', () => {
  const r = evaluatePrimaryOrderTransition(input({ stages: [] })); expect(r.allowed).toBe(false); expect(r.blockingReasons).toContain('approval_stages_not_configured');
 });
 it('allows only the role configured for the current stage', () => {
  expect(evaluatePrimaryOrderTransition(input({ actorRole: 'role-beta' })).allowed).toBe(false);
  const r = evaluatePrimaryOrderTransition(input()); expect(r.allowed).toBe(true); expect(r.nextStageIndex).toBe(1); expect(r.nextStatus).toBe('pending_review');
 });
 it('approves only after the configured final stage', () => {
  const r = evaluatePrimaryOrderTransition(input({ currentStageIndex: 1, actorRole: 'role-beta' })); expect(r.nextStatus).toBe('approved');
 });
 it('returns or rejects only from pending review at an authorized stage', () => {
  expect(evaluatePrimaryOrderTransition(input({ action: 'return' })).nextStatus).toBe('returned');
  expect(evaluatePrimaryOrderTransition(input({ action: 'reject' })).nextStatus).toBe('rejected');
  expect(evaluatePrimaryOrderTransition(input({ currentStatus: 'submitted' })).allowed).toBe(false);
 });
 it('resubmits returned orders at the same stage', () => {
  const r = evaluatePrimaryOrderTransition(input({ currentStatus: 'returned', action: 'resubmit', currentStageIndex: 1 }));
  expect(r.allowed).toBe(true); expect(r.nextStatus).toBe('pending_review'); expect(r.nextStageIndex).toBe(1);
 });
 it('requires explicit cancellation permission and blocks terminal cancellation', () => {
  expect(evaluatePrimaryOrderTransition(input({ action: 'cancel' })).allowed).toBe(false);
  expect(evaluatePrimaryOrderTransition(input({ action: 'cancel', cancellationPermitted: true })).nextStatus).toBe('cancelled');
  expect(evaluatePrimaryOrderTransition(input({ currentStatus: 'approved', action: 'cancel', cancellationPermitted: true })).allowed).toBe(false);
 });
 it('permits invoice creation only for approved orders', () => {
  expect(primaryOrderCanCreateInvoice('approved')).toBe(true); expect(primaryOrderCanCreateInvoice('pending_review')).toBe(false);
 });
 it('identifies terminal states', () => {
  expect(primaryOrderIsTerminal('invoiced')).toBe(true); expect(primaryOrderIsTerminal('pending_review')).toBe(false);
 });
});
