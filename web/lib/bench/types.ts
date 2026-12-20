// Mirrors bench/bench/models.py. Keep in sync when the bench service's models change.

export type Zone = "stable" | "degraded" | "critical";
export type RunStatus = "running" | "completed" | "stopped" | "failed";
export type Intensity = "light" | "moderate" | "heavy" | "extreme";

export type LoadConfig = {
  mode: "load";
  vus: number;
  duration_s: number;
  ramp_up_s: number;
  rate_limit_rps: number | null;
  intensity: Intensity;
  endpoints: Record<string, number>;
  timeout_ms: number;
};

export type BreakingPointConfig = {
  mode: "breaking_point";
  start_vus: number;
  step_vus: number;
  step_duration_s: number;
  max_vus: number;
  intensity: Intensity;
  endpoints: Record<string, number>;
  timeout_ms: number;
  degradation_factor: number;
  critical_factor: number;
  latency_slo_ms: number;
  error_degraded_pct: number;
  error_critical_pct: number;
  recovery_s: number;
  stop_after_critical_steps: number;
};

export type Snapshot = {
  t: number;
  phase: string;
  active_vus: number;
  requests: number;
  ok: number;
  failed: number;
  errors: Record<string, number>;
  rps: number;
  p50_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
  max_ms: number | null;
  mean_ms: number | null;
  target_cpu_pct: number | null;
  target_mem_bytes: number | null;
  target_in_flight: number | null;
  engine_cpu_pct: number | null;
  loop_lag_ms: number | null;
};

export type StepResult = {
  index: number;
  vus: number;
  start_t: number;
  end_t: number;
  requests: number;
  rps: number;
  p50_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
  error_pct: number;
  target_cpu_pct: number | null;
  zone: Zone;
  reasons: string[];
};

export type CapacityPoint = { vus: number; rps: number; p95_ms: number | null; error_pct: number; reason: string | null };
export type Finding = { severity: "high" | "medium" | "low" | "info"; title: string; detail: string };

export type Analysis = {
  baseline_p95_ms: number | null;
  first_degradation: CapacityPoint | null;
  critical_threshold: CapacityPoint | null;
  max_stable_capacity: CapacityPoint | null;
  max_tested_capacity: CapacityPoint | null;
  recovery: { measured: boolean; recovered: boolean; seconds: number | null; window_s: number; note: string } | null;
  generator_saturated: boolean;
  findings: Finding[];
  recommendations: string[];
};

export type Totals = {
  requests: number;
  ok: number;
  failed: number;
  error_pct: number;
  rps_avg: number;
  rps_peak: number;
  p50_ms: number | null;
  p95_ms: number | null;
  p99_ms: number | null;
  max_ms: number | null;
  errors: Record<string, number>;
};

export type EndpointStat = { path: string; requests: number; ok: number; failed: number; p50_ms: number | null; p95_ms: number | null; p99_ms: number | null };

export type TestRun = {
  id: string;
  kind: "load" | "breaking_point";
  config: LoadConfig | BreakingPointConfig;
  status: RunStatus;
  stop_reason: string | null;
  started_at: string;
  finished_at: string | null;
  target: { url: string; cpu_limit_cores: number | null; mem_limit_bytes: number | null; config: Record<string, number> };
  snapshots: Snapshot[];
  steps: StepResult[];
  endpoints: EndpointStat[];
  totals: Totals | null;
  analysis: Analysis | null;
};

export type Primitive = { algorithm: string; family: "classical" | "post_quantum"; kind: "key_exchange" | "signature"; op: string; ops_per_sec: number };

export type Handshake = {
  label: string;
  group: string;
  group_kind: "classical" | "hybrid" | "post_quantum";
  cert: string;
  available: boolean;
  handshakes_per_sec: number | null;
  mean_ms: number | null;
  client_hello_bytes: number | null;
  server_bytes: number | null;
  negotiated_group: string | null;
  signature_type: string | null;
  error: string | null;
};

export type PqcRun = {
  id: string;
  status: RunStatus;
  stop_reason: string | null;
  config: { seconds_per_algorithm: number; seconds_per_handshake_test: number };
  started_at: string;
  finished_at: string | null;
  openssl_version: string | null;
  primitives: Primitive[];
  handshakes: Handshake[];
  findings: Finding[];
  recommendations: string[];
};

export type LabStatus = {
  version: string;
  busy: boolean;
  current_test: { id: string; status: RunStatus; kind: string } | null;
  current_pqc: { id: string; status: RunStatus } | null;
  target: { url: string; reachable: boolean; error?: string; metrics?: { cpu_limit_cores: number | null; mem_limit_bytes: number | null; config: Record<string, number> } };
  endpoints: Record<string, string>;
  intensities: Record<Intensity, number>;
  limits: { max_vus: number; max_duration_s: number; max_rps: number; max_breaking_point_s: number; max_timeout_s: number };
};

export type TestSummary = {
  id: string;
  kind: "load" | "breaking_point";
  status: RunStatus;
  started_at: string;
  requests: number | null;
  rps_avg: number | null;
  p95_ms: number | null;
  error_pct: number | null;
  max_stable_rps: number | null;
};

export type PqcSummary = { id: string; status: RunStatus; started_at: string; handshakes: number };

/** Validated chart colors (dataviz validator, dark navy surface). */
export const COLORS = {
  series: "#3987e5",
  latency: { p50: "#86b6ef", p95: "#3987e5", p99: "#1c5cab" },
  postQuantum: "#3987e5", // categorical slot 1
  classical: "#d95926", // categorical slot 2
  status: { good: "#0ca30c", warning: "#fab219", critical: "#d03b3b" },
} as const;

export const ZONE_STYLE: Record<Zone, { color: string; label: string }> = {
  stable: { color: COLORS.status.good, label: "Stable" },
  degraded: { color: COLORS.status.warning, label: "Degradation" },
  critical: { color: COLORS.status.critical, label: "Critical" },
};
