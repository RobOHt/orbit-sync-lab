import type {
  NetworkProfile,
  NetworkProfileId,
  PreferredDirection,
  SessionState,
} from "./types";

export const NETWORK_PROFILES: Record<NetworkProfileId, NetworkProfile> = {
  healthy_wifi: {
    id: "healthy_wifi",
    label: "Healthy Clinic Wi-Fi",
    shortLabel: "Healthy Wi-Fi",
    description: "60ms RTT, 0% packet loss, immediate Firestore/Cloud Run ACKs.",
    online: true,
    minLatencyMs: 45,
    maxLatencyMs: 85,
    requestDropRate: 0,
    ackDropRate: 0,
    http503Rate: 0,
    authExpired: false,
  },
  spotty_home_lte: {
    id: "spotty_home_lte",
    label: "Spotty Home-Visit LTE",
    shortLabel: "Spotty Home LTE",
    description:
      "1.4-2.6s jitter, 35% uplink drop, 15% lost ACKs after server commit (typical basement/home session).",
    online: true,
    minLatencyMs: 1400,
    maxLatencyMs: 2600,
    requestDropRate: 0.35,
    ackDropRate: 0.15,
    http503Rate: 0.05,
    authExpired: false,
  },
  offline_basement: {
    id: "offline_basement",
    label: "Offline (No Cell / Wi-Fi)",
    shortLabel: "Offline",
    description:
      "Zero connectivity during in-home session and caregiver handoff signature.",
    online: false,
    minLatencyMs: 0,
    maxLatencyMs: 0,
    requestDropRate: 1,
    ackDropRate: 0,
    http503Rate: 0,
    authExpired: false,
  },
  ack_drop_storm: {
    id: "ack_drop_storm",
    label: "Lost-ACK Retry Storm",
    shortLabel: "Lost ACKs",
    description:
      "Server commits 100% of writes, but 65% of HTTP 200 responses time out before reaching the iPad.",
    online: true,
    minLatencyMs: 650,
    maxLatencyMs: 1400,
    requestDropRate: 0,
    ackDropRate: 0.65,
    http503Rate: 0,
    authExpired: false,
  },
  cloud_run_503: {
    id: "cloud_run_503",
    label: "Cloud Run 503 Outage",
    shortLabel: "503 Outage",
    description:
      "Backend returns HTTP 503 Service Unavailable during autoscaling cold start or upstream deploy.",
    online: true,
    minLatencyMs: 350,
    maxLatencyMs: 800,
    requestDropRate: 0,
    ackDropRate: 0,
    http503Rate: 1,
    authExpired: false,
  },
  auth_token_expired: {
    id: "auth_token_expired",
    label: "Expired Firebase Token (401)",
    shortLabel: "401 Auth Expired",
    description:
      "Firebase ID token expired mid-2hr session; server returns 401 until silent token refresh completes.",
    online: true,
    minLatencyMs: 180,
    maxLatencyMs: 320,
    requestDropRate: 0,
    ackDropRate: 0,
    http503Rate: 0,
    authExpired: true,
  },
};

export function createInitialSession(learner: "RutGin" | "MatLeo" = "RutGin"): SessionState {
  if (learner === "MatLeo") {
    return {
      sessionId: "sess_matleo_20261220_02",
      clientAlias: "MatLeo",
      clientFullLabel: "Mateo L. (Age 6 · School Visit)",
      setting: "School Visit",
      therapistName: "Jordan Patel, RBT",
      bcbaSupervisor: "Dr. Elena Morales, BCBA-D",
      startedAt: "2026-12-20T14:00:00.000Z",
      elapsedOffsetSec: 3420, // 57m
      clinicalNote:
        "Mateo transitioned into tabletop math with visual schedule support. Spontaneous 2-word mands increased during preferred sensory breaks.",
      status: "active",
      signature: null,
      lastUpdatedSeq: 0,
      abcEvents: [],
      programs: [
        {
          id: "prog_mat_mand",
          name: "Spontaneous 2-Word Manding",
          category: "skill_acquisition",
          status: "In progress",
          tags: ["Verbal Behavior", "Communication"],
          treatmentGoal:
            "Mateo will independently emit 2-word vocal mands (e.g., 'more bubbles', 'open box') across 4 novel motivating operations without echoic prompts.",
          masteryCriteria: "80% independent across 3 consecutive sessions (min 5 trials).",
          procedure:
            "Contrive motivating operations with preferred items in sight but out of reach. Wait 5 seconds before delivering partial vocal prompt.",
          lastRunLabel: "today",
          targets: [
            {
              id: "tgt_mand_play",
              name: "Request preferred toy (2-word phrase)",
              status: "In progress",
              description: "Contrived play break requests",
              minTrials: 5,
              trials: [
                { id: "seed_m1", outcome: "independent", timestamp: "2026-12-20T14:12:00.000Z", clientOpId: "seed_m1" },
                { id: "seed_m2", outcome: "independent", timestamp: "2026-12-20T14:18:00.000Z", clientOpId: "seed_m2" },
                { id: "seed_m3", outcome: "prompted", timestamp: "2026-12-20T14:25:00.000Z", clientOpId: "seed_m3" },
              ],
            },
            {
              id: "tgt_mand_help",
              name: "Request help with closed container",
              status: "In progress",
              description: "Wait 5s after handing sealed snack box",
              minTrials: 3,
              trials: [],
            },
          ],
          behaviorCount: 0,
        },
        {
          id: "prog_mat_trans",
          name: "Transition Between Classroom Stations",
          category: "skill_acquisition",
          status: "In progress",
          tags: ["School Skills", "Independence"],
          treatmentGoal:
            "When given a 2-minute visual timer countdown, Mateo will transition from preferred play to desk work within 30 seconds without vocal protest.",
          masteryCriteria: "85% independent across 4 consecutive school days.",
          procedure:
            "Present 2-minute countdown timer, pair verbal cue 'first work, then LEGO', reinforce calm walking within 30s.",
          lastRunLabel: "1 day ago",
          targets: [
            {
              id: "tgt_trans_timer",
              name: "Walk to table on timer chime",
              status: "In progress",
              description: "No physical guidance required",
              minTrials: 4,
              trials: [],
            },
          ],
          behaviorCount: 0,
        },
        {
          id: "prog_mat_protest",
          name: "**Vocal Protest / Dropping",
          category: "behavior_reduction",
          status: "In progress",
          tags: ["BIP", "Escape-Maintained"],
          treatmentGoal:
            "Reduce escape-maintained dropping to floor during academic demands to fewer than 1 instance per hour while reinforcing functional break requests.",
          masteryCriteria: "< 1 instance/session for 10 consecutive sessions.",
          procedure:
            "Prompt functional break card ('break please') immediately at precursor signs; follow through calmly on reduced demand.",
          lastRunLabel: "today",
          targets: [],
          behaviorCount: 1,
        },
      ],
    };
  }

  return {
    sessionId: "sess_rutgin_20261220_01",
    clientAlias: "RutGin",
    clientFullLabel: "Ruth G. (Age 5 · In-Home ABA)",
    setting: "Home Visit",
    therapistName: "Samira Chen, RBT",
    bcbaSupervisor: "Monique Alvarez, BCBA",
    startedAt: "2026-12-20T13:15:00.000Z",
    elapsedOffsetSec: 5312, // 1h 28m 32s
    clinicalNote:
      "Ruth attended to book reading and circle-time imitation in the living room with minimal redirection. Caregiver observed final 15 minutes for generalization.",
    status: "active",
    signature: null,
    lastUpdatedSeq: 0,
    abcEvents: [
      {
        id: "seed_abc_1",
        programId: "prog_tantrum",
        timestamp: "2026-12-20T13:42:00.000Z",
        antecedent: "Tablet put away for tabletop reading",
        behavior: "Active vocal protest and pushing chair back",
        consequence: "Prompted 'one more minute' card; redirected to book",
        durationSec: 45,
        clientOpId: "seed_abc_1",
      },
    ],
    programs: [
      {
        id: "prog_attending",
        name: "Attending to Non-Preferred Activity",
        category: "skill_acquisition",
        status: "In progress",
        tags: ["School Skills", "FERB"],
        treatmentGoal:
          "When instructed, Ruth will sit and attend during adult-directed, non-preferred activities (circle time, art/sensory, lunch) for up to 10 minutes without displaying maladaptive behaviors.",
        masteryCriteria:
          "Minimum of 10 minutes for 3 different non-preferred, adult-led activities across five consecutive sessions.",
        procedure:
          'Deliver cue "Time for [activity]". Start interval timer, reinforce calm sitting on a VR-2 schedule, and record whether Ruth remains engaged without protest for the full interval.',
        lastRunLabel: "today",
        targets: [
          {
            id: "tgt_book_4m",
            name: "Attend to Book: 4 minutes",
            status: "In progress",
            description: "Adult-directed picture book at dining table",
            minTrials: 3,
            trials: [
              { id: "seed_t1", outcome: "independent", timestamp: "2026-12-20T13:25:00.000Z", clientOpId: "seed_t1" },
              { id: "seed_t2", outcome: "independent", timestamp: "2026-12-20T13:34:00.000Z", clientOpId: "seed_t2" },
              { id: "seed_t3", outcome: "independent", timestamp: "2026-12-20T13:50:00.000Z", clientOpId: "seed_t3" },
            ],
          },
          {
            id: "tgt_circle_5m",
            name: "Attend to Circle Time: 5 minutes",
            status: "In progress",
            description: "Structured song + turn-taking mat activity",
            minTrials: 3,
            trials: [
              { id: "seed_t4", outcome: "prompted", timestamp: "2026-12-20T14:05:00.000Z", clientOpId: "seed_t4" },
            ],
          },
        ],
        behaviorCount: 0,
      },
      {
        id: "prog_ablls",
        name: "ABLLS-R Visual Performance (B8)",
        category: "skill_acquisition",
        status: "In progress",
        tags: ["ABLLS-R", "Assessment"],
        treatmentGoal:
          "Ruth will sort non-identical pictures by category (animals, vehicles, clothing) across an array of 6 cards with 90% accuracy.",
        masteryCriteria: "90% independent across 3 consecutive sessions (min 5 trials).",
        procedure:
          "Place 3 anchor category cards on table, hand randomized non-identical card, say 'Put with same group'.",
        lastRunLabel: "2 days ago",
        targets: [
          {
            id: "tgt_sort_animals",
            name: "Sort non-identical animals vs. vehicles",
            status: "In progress",
            description: "Field of 6 mixed cards",
            minTrials: 5,
            trials: [],
          },
        ],
        behaviorCount: 0,
      },
      {
        id: "prog_2step",
        name: "Following 2-Step Home Instructions",
        category: "skill_acquisition",
        status: "In progress",
        tags: ["Receptive", "Daily Living"],
        treatmentGoal:
          "When given a 2-step everyday instruction in the home (e.g., 'throw away napkin and wash hands'), Ruth will complete both steps independently.",
        masteryCriteria: "80% independent across 3 consecutive sessions (min 4 trials).",
        procedure:
          "Gain eye contact, deliver 2-step instruction once at natural volume, wait 5s before gestural prompt.",
        lastRunLabel: "today",
        isCustom: true,
        targets: [
          {
            id: "tgt_2step_clean",
            name: "Clean up puzzle + put box on shelf",
            status: "In progress",
            description: "End-of-activity routine",
            minTrials: 4,
            trials: [
              { id: "seed_t5", outcome: "independent", timestamp: "2026-12-20T14:15:00.000Z", clientOpId: "seed_t5" },
              { id: "seed_t6", outcome: "incorrect", timestamp: "2026-12-20T14:22:00.000Z", clientOpId: "seed_t6" },
            ],
          },
        ],
        behaviorCount: 0,
      },
      {
        id: "prog_abc",
        name: "**ABC Data Collection",
        category: "behavior_reduction",
        status: "In progress",
        tags: ["FBA", "Behavior"],
        treatmentGoal:
          "Capture structured Antecedent-Behavior-Consequence instances across novel home transitions to refine functional behavior plan.",
        masteryCriteria: "Ongoing observational logging.",
        procedure: "Log antecedent trigger, topography, consequence, and duration whenever precursor or target behavior occurs.",
        lastRunLabel: "today",
        targets: [],
        behaviorCount: 0,
      },
      {
        id: "prog_aggression",
        name: "**Aggression Toward Peer/Adult",
        category: "behavior_reduction",
        status: "In progress",
        tags: ["Safety", "BIP"],
        treatmentGoal:
          "Decrease hitting/pushing during denied access to 0 instances per session using functional communication replacement.",
        masteryCriteria: "0 instances across 10 consecutive sessions.",
        procedure: "Block neutrally without verbal reprimand, prompt FCT card 'my turn / wait', reinforce calm hands.",
        lastRunLabel: "today",
        targets: [],
        behaviorCount: 2,
      },
      {
        id: "prog_elopement",
        name: "**Elopement",
        category: "behavior_reduction",
        status: "In progress",
        tags: ["Safety", "BIP"],
        treatmentGoal:
          "Eliminate running beyond arm's reach (>6 ft) from instructional area without permission.",
        masteryCriteria: "0 instances across 15 consecutive sessions.",
        procedure: "Position between learner and doorway; prompt 'all done' or 'walk please' before leaving table.",
        lastRunLabel: "today",
        targets: [],
        behaviorCount: 1,
      },
      {
        id: "prog_tantrum",
        name: "**Tantrum / Active Protest",
        category: "behavior_reduction",
        status: "In progress",
        tags: ["BIP", "FERB"],
        treatmentGoal:
          "Reduce active protest episodes (>15s crying/chair pushing) during non-preferred transitions.",
        masteryCriteria: "< 1 episode/session across 5 consecutive sessions.",
        procedure: "Honor functional break card; maintain calm neutral wait until quiet for 5 seconds.",
        lastRunLabel: "today",
        targets: [],
        behaviorCount: 1,
      },
    ],
  };
}

export interface ClinicalPresetDataset {
  id: string;
  name: string;
  clientLabel: string;
  metricUnit: string;
  direction: PreferredDirection;
  baseline: number[];
  intervention: number[];
  clinicalContext: string;
}

export const CLINICAL_DC_CDC_PRESETS: ClinicalPresetDataset[] = [
  {
    id: "ruth_attending",
    name: "Ruth — Attending to Non-Preferred Activity (%)",
    clientLabel: "RutGin · Skill Acquisition",
    metricUnit: "% Independent Trials",
    direction: "higher",
    baseline: [35, 40, 38, 45, 42, 40],
    intervention: [55, 62, 68, 70, 76, 80, 84, 88],
    clinicalContext:
      "Direct skill-acquisition progression across 6 baseline sessions and 8 VR-2 FERB intervention sessions. Use 'Push Live Session' to append your live Orbit session score directly to this graph.",
  },
  {
    id: "mateo_worksheet",
    name: "Mateo — Spontaneous Manding Rate (Finni Worksheet Style)",
    clientLabel: "MatLeo · Verbal Behavior",
    metricUnit: "Mands / Session",
    direction: "higher",
    baseline: [3, 4, 3, 5, 4, 4],
    intervention: [6, 7, 6, 8, 9, 8, 10, 11],
    clinicalContext:
      "Inspired by Finni Health's Dual-Criteria / Conservative Dual-Criteria clinician worksheet: projects baseline mean + split-middle trend and adds the +0.25 SD conservative shift without overwriting DC.",
  },
  {
    id: "ruth_elopement",
    name: "Ruth — Elopement Reduction (Lower Preferred)",
    clientLabel: "RutGin · Behavior Reduction",
    metricUnit: "Instances / Session",
    direction: "lower",
    baseline: [9, 8, 10, 8, 9, 7],
    intervention: [6, 5, 6, 4, 3, 3, 2, 1],
    clinicalContext:
      "Behavior reduction series where lower values are preferred. Both projected mean and split-middle trend shift downward by -0.25 SD under Conservative Dual-Criteria.",
  },
];
