export type TrialOutcome = "independent" | "prompted" | "incorrect";

export type ProgramCategory = "skill_acquisition" | "behavior_reduction";

export type ProgramFilter = "not_run" | "run" | "custom";

export type SyncMode = "local_first" | "naive";

export type NetworkProfileId =
  | "healthy_wifi"
  | "spotty_home_lte"
  | "offline_basement"
  | "ack_drop_storm"
  | "cloud_run_503"
  | "auth_token_expired";

export interface NetworkProfile {
  id: NetworkProfileId;
  label: string;
  shortLabel: string;
  description: string;
  online: boolean;
  minLatencyMs: number;
  maxLatencyMs: number;
  requestDropRate: number; // fails before reaching server
  ackDropRate: number; // server commits, response lost in transit
  http503Rate: number;
  authExpired: boolean;
}

export interface TrialRecord {
  id: string;
  outcome: TrialOutcome;
  timestamp: string;
  clientOpId: string;
}

export interface TargetItem {
  id: string;
  name: string;
  status: "In progress" | "Mastered" | "Baseline";
  description: string;
  minTrials: number;
  trials: TrialRecord[];
}

export interface AbcEvent {
  id: string;
  programId: string;
  timestamp: string;
  antecedent: string;
  behavior: string;
  consequence: string;
  durationSec: number;
  clientOpId: string;
}

export interface ProgramItem {
  id: string;
  name: string;
  category: ProgramCategory;
  status: "In progress" | "Baseline" | "Maintenance";
  tags: string[];
  treatmentGoal: string;
  masteryCriteria: string;
  procedure: string;
  lastRunLabel: string;
  isCustom?: boolean;
  targets: TargetItem[];
  behaviorCount: number;
}

export interface CaregiverSignature {
  caregiverName: string;
  relationship: string;
  signedAt: string;
  strokeCount: number;
  dataUrlDigest: string;
  payloadSha256: string;
  signedOffline: boolean;
  signatureDataUrl?: string;
}

export interface SessionState {
  sessionId: string;
  clientAlias: string;
  clientFullLabel: string;
  setting: "Home Visit" | "School Visit" | "Clinic";
  therapistName: string;
  bcbaSupervisor: string;
  startedAt: string;
  elapsedOffsetSec: number;
  programs: ProgramItem[];
  abcEvents: AbcEvent[];
  clinicalNote: string;
  status: "active" | "signed_pending_sync" | "signed_synced";
  signature: CaregiverSignature | null;
  lastUpdatedSeq: number;
}

export type OutboxOpType =
  | "TRIAL_RECORDED"
  | "TRIAL_UNDONE"
  | "BEHAVIOR_LOGGED"
  | "NOTE_UPDATED"
  | "SESSION_SIGNED";

export interface OutboxOpPayloadMap {
  TRIAL_RECORDED: {
    programId: string;
    targetId: string;
    trialId: string;
    outcome: TrialOutcome;
    timestamp: string;
  };
  TRIAL_UNDONE: {
    programId: string;
    targetId: string;
    trialId: string;
  };
  BEHAVIOR_LOGGED: {
    event: AbcEvent;
  };
  NOTE_UPDATED: {
    clinicalNote: string;
  };
  SESSION_SIGNED: {
    signature: CaregiverSignature;
    clinicalNote: string;
    requiresMaxSeq: number;
  };
}

export type OutboxOpStatus =
  | "queued"
  | "in_flight"
  | "acked"
  | "retry_scheduled"
  | "auth_paused"
  | "failed_naive";

export interface OutboxOp<T extends OutboxOpType = OutboxOpType> {
  clientOpId: string;
  sessionId: string;
  seq: number;
  type: T;
  payload: OutboxOpPayloadMap[T];
  createdAt: string;
  status: OutboxOpStatus;
  attempts: number;
  lastError: string | null;
  nextRetryAt: number | null;
  ackedAt: string | null;
  deduplicatedOnServer?: boolean;
}

export interface CloudLedgerEvent {
  id: string;
  timestamp: string;
  clientOpId: string;
  seq: number;
  opType: OutboxOpType;
  outcome:
    | "COMMITTED"
    | "DEDUPLICATED_ACK"
    | "DUPLICATE_CREATED_NAIVE"
    | "REJECTED_401"
    | "REJECTED_503"
    | "REJECTED_CAUSAL_BARRIER"
    | "DROPPED_IN_TRANSIT"
    | "ACK_LOST_AFTER_COMMIT";
  detail: string;
}

export interface CloudReceiverState {
  session: SessionState;
  acceptedOpIds: string[];
  highestSeqApplied: number;
  duplicateReplaysBlocked: number;
  naiveDuplicatesCreated: number;
  causalViolationsBlocked: number;
  totalWritesCommitted: number;
  ledger: CloudLedgerEvent[];
}

export interface BenchmarkScenarioResult {
  id: string;
  name: string;
  category: string;
  description: string;
  opsSubmitted: number;
  naive: {
    uiBlockedMs: number;
    opsLost: number;
    duplicateTrialsCreated: number;
    signatureFailed: boolean;
    causalOrderViolated: boolean;
    stateParity: boolean;
  };
  localFirst: {
    uiBlockedMs: number;
    opsLost: number;
    duplicateTrialsCreated: number;
    duplicatesBlockedByIdempotency: number;
    signatureFailed: boolean;
    causalOrderViolated: boolean;
    stateParity: boolean;
    retriesNeeded: number;
  };
}

export interface BenchmarkSummary {
  scenarios: BenchmarkScenarioResult[];
  totals: {
    naiveAvgBlockedMs: number;
    localFirstAvgBlockedMs: number;
    naiveTotalLost: number;
    localFirstTotalLost: number;
    naiveTotalDuplicates: number;
    localFirstTotalDuplicates: number;
    localFirstDuplicatesBlocked: number;
    naiveSignatureFailures: number;
    localFirstSignatureFailures: number;
    naiveParityCount: number;
    localFirstParityCount: number;
  };
}

export type PreferredDirection = "higher" | "lower";

export interface DcCdcPointClassification {
  index: number; // 1-based overall session index
  phaseIndex: number; // 1-based within intervention phase
  value: number;
  projectedMean: number;
  projectedTrend: number;
  cdcMean: number;
  cdcTrend: number;
  meetsDc: boolean;
  meetsCdc: boolean;
  label: "Meets CDC" | "Meets DC only" | "Below criteria";
}

export interface DcCdcResult {
  valid: boolean;
  error?: string;
  direction: PreferredDirection;
  baseline: number[];
  intervention: number[];
  baselineMean: number;
  baselineSampleSd: number;
  sdShift: number; // 0.25 * s (signed according to direction)
  splitMiddleSlope: number;
  splitMiddleIntercept: number; // value at session x=0
  firstHalfPoint: { x: number; y: number };
  secondHalfPoint: { x: number; y: number };
  dcCount: number;
  cdcCount: number;
  interventionCount: number;
  fisherCriticalCount: number | null;
  cdcMeetsFisherThreshold: boolean;
  binomialOneTailedP: number;
  points: DcCdcPointClassification[];
}
