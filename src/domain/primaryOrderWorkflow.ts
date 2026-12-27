export type PrimaryOrderStatus = 'submitted' | 'pending_review' | 'returned' | 'approved' | 'rejected' | 'cancelled' | 'invoiced';
export type PrimaryOrderAction = 'approve' | 'return' | 'reject' | 'resubmit' | 'cancel';
export interface PrimaryApprovalStage { stageId: string; allowedActorRoles: string[]; }
export interface PrimaryOrderWorkflowInput {
  currentStatus: PrimaryOrderStatus; currentStageIndex: number; stages: PrimaryApprovalStage[];
  action: PrimaryOrderAction; actorRole: string; cancellationPermitted: boolean;
}
export interface PrimaryOrderWorkflowDecision {
  allowed: boolean; nextStatus: PrimaryOrderStatus | null; nextStageIndex: number | null;
  completedStageId: string | null; blockingReasons: string[];
}
/** Configurable evaluator; it deliberately defines no default approval chain. */
export function evaluatePrimaryOrderTransition(input: PrimaryOrderWorkflowInput): PrimaryOrderWorkflowDecision {
  const deny = (reason: string): PrimaryOrderWorkflowDecision => ({
    allowed: false, nextStatus: null, nextStageIndex: null, completedStageId: null, blockingReasons: [reason],
  });
  if (!input.actorRole.trim()) return deny('actor_role_missing');
  if (input.stages.length === 0) return deny('approval_stages_not_configured');
  if (!Number.isInteger(input.currentStageIndex) || input.currentStageIndex < 0 || input.currentStageIndex >= input.stages.length) return deny('current_stage_index_invalid');
  if (input.stages.some(s => !s.stageId.trim() || s.allowedActorRoles.length === 0)) return deny('approval_stage_configuration_invalid');
  if (input.action === 'resubmit') {
    if (input.currentStatus !== 'returned') return deny('only_returned_orders_can_be_resubmitted');
    return { allowed: true, nextStatus: 'pending_review', nextStageIndex: input.currentStageIndex, completedStageId: null, blockingReasons: [] };
  }
  if (input.action === 'cancel') {
    if (!input.cancellationPermitted) return deny('cancellation_permission_not_granted');
    if (!['submitted', 'pending_review', 'returned'].includes(input.currentStatus)) return deny('order_status_cannot_be_cancelled');
    return { allowed: true, nextStatus: 'cancelled', nextStageIndex: input.currentStageIndex, completedStageId: null, blockingReasons: [] };
  }
  if (input.currentStatus !== 'pending_review') return deny('order_not_waiting_for_review');
  const stage = input.stages[input.currentStageIndex];
  if (!stage.allowedActorRoles.includes(input.actorRole)) return deny('actor_role_not_authorized_for_current_stage');
  if (input.action === 'return') return { allowed: true, nextStatus: 'returned', nextStageIndex: input.currentStageIndex, completedStageId: stage.stageId, blockingReasons: [] };
  if (input.action === 'reject') return { allowed: true, nextStatus: 'rejected', nextStageIndex: input.currentStageIndex, completedStageId: stage.stageId, blockingReasons: [] };
  const next = input.currentStageIndex + 1;
  const final = next >= input.stages.length;
  return { allowed: true, nextStatus: final ? 'approved' : 'pending_review', nextStageIndex: final ? input.currentStageIndex : next, completedStageId: stage.stageId, blockingReasons: [] };
}
export function primaryOrderCanCreateInvoice(status: PrimaryOrderStatus): boolean { return status === 'approved'; }
export function primaryOrderIsTerminal(status: PrimaryOrderStatus): boolean {
  return status === 'approved' || status === 'rejected' || status === 'cancelled' || status === 'invoiced';
}
