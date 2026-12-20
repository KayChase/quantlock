export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      alerts: {
        Row: {
          created_at: string;
          dedupe_key: string | null;
          emailed_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["alert_kind"];
          org_id: string;
          payload: NonNullable<Json>;
          read_at: string | null;
          severity: string;
          target_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dedupe_key?: string | null;
          emailed_at?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["alert_kind"];
          org_id: string;
          payload?: NonNullable<Json>;
          read_at?: string | null;
          severity?: string;
          target_id?: string | null;
        };
        Update: {
          created_at?: string;
          dedupe_key?: string | null;
          emailed_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["alert_kind"];
          org_id?: string;
          payload?: NonNullable<Json>;
          read_at?: string | null;
          severity?: string;
          target_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "alerts_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "alerts_target_id_fkey";
            columns: ["target_id"];
            isOneToOne: false;
            referencedRelation: "targets";
            referencedColumns: ["id"];
          },
        ];
      };
      attestations: {
        Row: {
          attested_at: string;
          domains_snapshot: string[];
          id: string;
          ip: unknown;
          org_id: string;
          statement_text: string;
          statement_version: string;
          user_agent: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attested_at?: string;
          domains_snapshot: string[];
          id?: string;
          ip?: unknown;
          org_id: string;
          statement_text: string;
          statement_version: string;
          user_agent?: string | null;
          user_id: string;
        };
        Update: {
          attested_at?: string;
          domains_snapshot?: string[];
          id?: string;
          ip?: unknown;
          org_id?: string;
          statement_text?: string;
          statement_version?: string;
          user_agent?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "attestations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          entity: string | null;
          entity_id: string | null;
          id: number;
          ip: unknown;
          metadata: NonNullable<Json>;
          org_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          entity?: string | null;
          entity_id?: string | null;
          id?: never;
          ip?: unknown;
          metadata?: NonNullable<Json>;
          org_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          entity?: string | null;
          entity_id?: string | null;
          id?: never;
          ip?: unknown;
          metadata?: NonNullable<Json>;
          org_id?: string | null;
        };
        Relationships: [];
      };
      audit_requests: {
        Row: {
          contact_email: string;
          contact_name: string;
          created_at: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          ip_hash: string | null;
          message: string | null;
          org_name: string;
          role: string | null;
          sector: string;
          status: string;
          website: string | null;
        };
        ComputedFields: never;
        Insert: {
          contact_email: string;
          contact_name: string;
          created_at?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          ip_hash?: string | null;
          message?: string | null;
          org_name: string;
          role?: string | null;
          sector: string;
          status?: string;
          website?: string | null;
        };
        Update: {
          contact_email?: string;
          contact_name?: string;
          created_at?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          ip_hash?: string | null;
          message?: string | null;
          org_name?: string;
          role?: string | null;
          sector?: string;
          status?: string;
          website?: string | null;
        };
        Relationships: [];
      };
      domains: {
        Row: {
          approval: Database["public"]["Enums"]["approval_status"];
          approved_at: string | null;
          approved_by: string | null;
          created_at: string;
          discovered_at: string | null;
          hostname: string;
          id: string;
          notes: string | null;
          org_id: string;
          parent_domain_id: string | null;
          resolves: boolean | null;
          source: Database["public"]["Enums"]["domain_source"];
          updated_at: string;
          verification_checked_at: string | null;
          verification_error: string | null;
          verification_method: string | null;
          verification_token: string | null;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          approval?: Database["public"]["Enums"]["approval_status"];
          approved_at?: string | null;
          approved_by?: string | null;
          created_at?: string;
          discovered_at?: string | null;
          hostname: string;
          id?: string;
          notes?: string | null;
          org_id: string;
          parent_domain_id?: string | null;
          resolves?: boolean | null;
          source?: Database["public"]["Enums"]["domain_source"];
          updated_at?: string;
          verification_checked_at?: string | null;
          verification_error?: string | null;
          verification_method?: string | null;
          verification_token?: string | null;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          approval?: Database["public"]["Enums"]["approval_status"];
          approved_at?: string | null;
          approved_by?: string | null;
          created_at?: string;
          discovered_at?: string | null;
          hostname?: string;
          id?: string;
          notes?: string | null;
          org_id?: string;
          parent_domain_id?: string | null;
          resolves?: boolean | null;
          source?: Database["public"]["Enums"]["domain_source"];
          updated_at?: string;
          verification_checked_at?: string | null;
          verification_error?: string | null;
          verification_method?: string | null;
          verification_token?: string | null;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "domains_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "domains_parent_domain_id_fkey";
            columns: ["parent_domain_id"];
            isOneToOne: false;
            referencedRelation: "domains";
            referencedColumns: ["id"];
          },
        ];
      };
      findings: {
        Row: {
          check_key: string;
          created_at: string;
          id: string;
          org_id: string;
          priority: Database["public"]["Enums"]["finding_priority"];
          result_id: string;
          summary: string;
        };
        ComputedFields: never;
        Insert: {
          check_key: string;
          created_at?: string;
          id?: string;
          org_id: string;
          priority: Database["public"]["Enums"]["finding_priority"];
          result_id: string;
          summary: string;
        };
        Update: {
          check_key?: string;
          created_at?: string;
          id?: string;
          org_id?: string;
          priority?: Database["public"]["Enums"]["finding_priority"];
          result_id?: string;
          summary?: string;
        };
        Relationships: [
          {
            foreignKeyName: "findings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "findings_result_id_fkey";
            columns: ["result_id"];
            isOneToOne: false;
            referencedRelation: "latest_target_results";
            referencedColumns: ["result_id"];
          },
          {
            foreignKeyName: "findings_result_id_fkey";
            columns: ["result_id"];
            isOneToOne: false;
            referencedRelation: "scan_results";
            referencedColumns: ["id"];
          },
        ];
      };
      free_checks: {
        Row: {
          created_at: string;
          expires_at: string;
          grade: string | null;
          hostname: string;
          id: string;
          ip_hash: string;
          job_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at?: string;
          grade?: string | null;
          hostname: string;
          id?: string;
          ip_hash: string;
          job_id?: string | null;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          grade?: string | null;
          hostname?: string;
          id?: string;
          ip_hash?: string;
          job_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "free_checks_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "scan_jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_prefs: {
        Row: {
          alerts_immediate: boolean;
          digest: string;
          last_digest_at: string | null;
          org_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          alerts_immediate?: boolean;
          digest?: string;
          last_digest_at?: string | null;
          org_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          alerts_immediate?: boolean;
          digest?: string;
          last_digest_at?: string | null;
          org_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_prefs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      org_members: {
        Row: {
          created_at: string;
          org_id: string;
          role: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          org_id: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          org_id?: string;
          role?: Database["public"]["Enums"]["org_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "org_members_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          id: string;
          last_monitoring_scan_at: string | null;
          monitoring_interval_days: number;
          name: string;
          sector: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          last_monitoring_scan_at?: string | null;
          monitoring_interval_days?: number;
          name: string;
          sector?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          last_monitoring_scan_at?: string | null;
          monitoring_interval_days?: number;
          name?: string;
          sector?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          email: string | null;
          full_name: string | null;
          id: string;
          is_platform_admin: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id: string;
          is_platform_admin?: boolean;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id?: string;
          is_platform_admin?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      questionnaire_answers: {
        Row: {
          answer: Json | null;
          is_unknown: boolean;
          org_id: string;
          question_key: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          answer?: Json | null;
          is_unknown?: boolean;
          org_id: string;
          question_key: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          answer?: Json | null;
          is_unknown?: boolean;
          org_id?: string;
          question_key?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "questionnaire_answers_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      rate_limit_hits: {
        Row: {
          bucket: string;
          hits: number;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          hits?: number;
          window_start: string;
        };
        Update: {
          bucket?: string;
          hits?: number;
          window_start?: string;
        };
        Relationships: [];
      };
      reports: {
        Row: {
          created_at: string;
          created_by: string | null;
          exec_summary: string | null;
          generated_at: string | null;
          id: string;
          notes: string | null;
          org_id: string;
          pdf_path: string | null;
          pdf_sha256: string | null;
          published_at: string | null;
          sent_at: string | null;
          sent_to: string[] | null;
          snapshot: NonNullable<Json>;
          status: Database["public"]["Enums"]["report_status"];
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          exec_summary?: string | null;
          generated_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id: string;
          pdf_path?: string | null;
          pdf_sha256?: string | null;
          published_at?: string | null;
          sent_at?: string | null;
          sent_to?: string[] | null;
          snapshot?: NonNullable<Json>;
          status?: Database["public"]["Enums"]["report_status"];
          title?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          exec_summary?: string | null;
          generated_at?: string | null;
          id?: string;
          notes?: string | null;
          org_id?: string;
          pdf_path?: string | null;
          pdf_sha256?: string | null;
          published_at?: string | null;
          sent_at?: string | null;
          sent_to?: string[] | null;
          snapshot?: NonNullable<Json>;
          status?: Database["public"]["Enums"]["report_status"];
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reports_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      roadmap_items: {
        Row: {
          active: boolean;
          affected: NonNullable<Json>;
          created_at: string;
          effort: Database["public"]["Enums"]["roadmap_effort"];
          id: string;
          org_id: string;
          owner: Database["public"]["Enums"]["roadmap_owner"];
          priority: Database["public"]["Enums"]["finding_priority"];
          resolved_at: string | null;
          rule_key: string;
          sort_order: number;
          status: Database["public"]["Enums"]["roadmap_status"];
          status_updated_at: string | null;
          status_updated_by: string | null;
          technical_detail: string | null;
          title: string;
          updated_at: string;
          why: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          affected?: NonNullable<Json>;
          created_at?: string;
          effort: Database["public"]["Enums"]["roadmap_effort"];
          id?: string;
          org_id: string;
          owner: Database["public"]["Enums"]["roadmap_owner"];
          priority: Database["public"]["Enums"]["finding_priority"];
          resolved_at?: string | null;
          rule_key: string;
          sort_order?: number;
          status?: Database["public"]["Enums"]["roadmap_status"];
          status_updated_at?: string | null;
          status_updated_by?: string | null;
          technical_detail?: string | null;
          title: string;
          updated_at?: string;
          why: string;
        };
        Update: {
          active?: boolean;
          affected?: NonNullable<Json>;
          created_at?: string;
          effort?: Database["public"]["Enums"]["roadmap_effort"];
          id?: string;
          org_id?: string;
          owner?: Database["public"]["Enums"]["roadmap_owner"];
          priority?: Database["public"]["Enums"]["finding_priority"];
          resolved_at?: string | null;
          rule_key?: string;
          sort_order?: number;
          status?: Database["public"]["Enums"]["roadmap_status"];
          status_updated_at?: string | null;
          status_updated_by?: string | null;
          technical_detail?: string | null;
          title?: string;
          updated_at?: string;
          why?: string;
        };
        Relationships: [
          {
            foreignKeyName: "roadmap_items_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      scan_evidence: {
        Row: {
          check_name: string;
          command: string | null;
          created_at: string;
          id: string;
          raw_output: string;
          result_id: string;
        };
        ComputedFields: never;
        Insert: {
          check_name: string;
          command?: string | null;
          created_at?: string;
          id?: string;
          raw_output: string;
          result_id: string;
        };
        Update: {
          check_name?: string;
          command?: string | null;
          created_at?: string;
          id?: string;
          raw_output?: string;
          result_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "scan_evidence_result_id_fkey";
            columns: ["result_id"];
            isOneToOne: false;
            referencedRelation: "latest_target_results";
            referencedColumns: ["result_id"];
          },
          {
            foreignKeyName: "scan_evidence_result_id_fkey";
            columns: ["result_id"];
            isOneToOne: false;
            referencedRelation: "scan_results";
            referencedColumns: ["id"];
          },
        ];
      };
      scan_jobs: {
        Row: {
          attempts: number;
          created_at: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["job_kind"];
          locked_at: string | null;
          locked_by: string | null;
          org_id: string | null;
          params: NonNullable<Json>;
          priority: number;
          requested_by: string | null;
          requester_ip: unknown;
          run_after: string;
          started_at: string | null;
          status: Database["public"]["Enums"]["job_status"];
          summary: Json | null;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          kind: Database["public"]["Enums"]["job_kind"];
          locked_at?: string | null;
          locked_by?: string | null;
          org_id?: string | null;
          params?: NonNullable<Json>;
          priority?: number;
          requested_by?: string | null;
          requester_ip?: unknown;
          run_after?: string;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["job_status"];
          summary?: Json | null;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          kind?: Database["public"]["Enums"]["job_kind"];
          locked_at?: string | null;
          locked_by?: string | null;
          org_id?: string | null;
          params?: NonNullable<Json>;
          priority?: number;
          requested_by?: string | null;
          requester_ip?: unknown;
          run_after?: string;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["job_status"];
          summary?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: "scan_jobs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      scan_results: {
        Row: {
          checked_at: string;
          hostname: string;
          id: string;
          job_id: string;
          openssl_version: string;
          org_id: string | null;
          port: number;
          posture: string | null;
          protocol: Database["public"]["Enums"]["target_protocol"];
          resolved_ip: unknown;
          result: NonNullable<Json>;
          scanner_version: string;
          status: Database["public"]["Enums"]["result_status"];
          target_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          checked_at?: string;
          hostname: string;
          id?: string;
          job_id: string;
          openssl_version: string;
          org_id?: string | null;
          port: number;
          posture?: string | null;
          protocol: Database["public"]["Enums"]["target_protocol"];
          resolved_ip?: unknown;
          result?: NonNullable<Json>;
          scanner_version: string;
          status: Database["public"]["Enums"]["result_status"];
          target_id?: string | null;
        };
        Update: {
          checked_at?: string;
          hostname?: string;
          id?: string;
          job_id?: string;
          openssl_version?: string;
          org_id?: string | null;
          port?: number;
          posture?: string | null;
          protocol?: Database["public"]["Enums"]["target_protocol"];
          resolved_ip?: unknown;
          result?: NonNullable<Json>;
          scanner_version?: string;
          status?: Database["public"]["Enums"]["result_status"];
          target_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "scan_results_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "scan_jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scan_results_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scan_results_target_id_fkey";
            columns: ["target_id"];
            isOneToOne: false;
            referencedRelation: "targets";
            referencedColumns: ["id"];
          },
        ];
      };
      scores: {
        Row: {
          breakdown: NonNullable<Json>;
          computed_at: string;
          id: string;
          inputs_hash: string;
          org_id: string;
          score: number | null;
          weights_version: string;
        };
        ComputedFields: never;
        Insert: {
          breakdown: NonNullable<Json>;
          computed_at?: string;
          id?: string;
          inputs_hash?: string;
          org_id: string;
          score?: number | null;
          weights_version: string;
        };
        Update: {
          breakdown?: NonNullable<Json>;
          computed_at?: string;
          id?: string;
          inputs_hash?: string;
          org_id?: string;
          score?: number | null;
          weights_version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "scores_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      targets: {
        Row: {
          created_at: string;
          domain_id: string | null;
          enabled: boolean;
          hostname: string;
          id: string;
          org_id: string;
          port: number;
          protocol: Database["public"]["Enums"]["target_protocol"];
          provider: string | null;
          role: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          domain_id?: string | null;
          enabled?: boolean;
          hostname: string;
          id?: string;
          org_id: string;
          port: number;
          protocol: Database["public"]["Enums"]["target_protocol"];
          provider?: string | null;
          role?: string | null;
        };
        Update: {
          created_at?: string;
          domain_id?: string | null;
          enabled?: boolean;
          hostname?: string;
          id?: string;
          org_id?: string;
          port?: number;
          protocol?: Database["public"]["Enums"]["target_protocol"];
          provider?: string | null;
          role?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "targets_domain_id_fkey";
            columns: ["domain_id"];
            isOneToOne: false;
            referencedRelation: "domains";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "targets_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      vendors: {
        Row: {
          category: string | null;
          created_at: string;
          email_marked_sent_at: string | null;
          id: string;
          name: string;
          org_id: string;
          source_question: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          created_at?: string;
          email_marked_sent_at?: string | null;
          id?: string;
          name: string;
          org_id: string;
          source_question?: string | null;
          updated_at?: string;
        };
        Update: {
          category?: string | null;
          created_at?: string;
          email_marked_sent_at?: string | null;
          id?: string;
          name?: string;
          org_id?: string;
          source_question?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "vendors_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      latest_target_results: {
        Row: {
          checked_at: string;
          hostname: string;
          org_id: string | null;
          port: number;
          posture: string | null;
          protocol: Database["public"]["Enums"]["target_protocol"];
          result: NonNullable<Json>;
          result_id: string;
          status: Database["public"]["Enums"]["result_status"];
          target_id: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "scan_results_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "scan_results_target_id_fkey";
            columns: ["target_id"];
            isOneToOne: false;
            referencedRelation: "targets";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      claim_scan_job: {
        Args: {
          p_kinds: Database["public"]["Enums"]["job_kind"][];
          p_worker: string;
        };
        Returns: {
          attempts: number;
          created_at: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          kind: Database["public"]["Enums"]["job_kind"];
          locked_at: string | null;
          locked_by: string | null;
          org_id: string | null;
          params: NonNullable<Json>;
          priority: number;
          requested_by: string | null;
          requester_ip: unknown;
          run_after: string;
          started_at: string | null;
          status: Database["public"]["Enums"]["job_status"];
          summary: Json | null;
        }[];
        SetofOptions: {
          from: "*";
          to: "scan_jobs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      domain_is_verified: {
        Args: { p_hostname: string; p_org: string };
        Returns: boolean;
      };
      enqueue_due_rescans: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      grant_platform_admin: { Args: { p_email: string }; Returns: undefined };
      is_org_member: { Args: { target_org: string }; Returns: boolean };
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      monitoring_active: { Args: { p_org: string }; Returns: boolean };
      org_role_of: {
        Args: { target_org: string };
        Returns: Database["public"]["Enums"]["org_role"];
      };
      purge_expired_free_checks: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      rate_limit_hit: {
        Args: { p_bucket: string; p_max: number; p_window_seconds: number };
        Returns: boolean;
      };
      requeue_stale_jobs: { Args: { p_older_than?: string }; Returns: number };
      unattested_domains: { Args: { target_org: string }; Returns: string[] };
    };
    Enums: {
      alert_kind:
        | "became_pq_ready"
        | "regressed"
        | "cert_expiring"
        | "new_subdomain"
        | "unreachable";
      approval_status: "pending" | "approved" | "rejected";
      domain_source: "manual" | "ct_discovered";
      finding_priority: "fix_now" | "plan_this_year" | "monitor" | "ask_vendor";
      job_kind: "free_check" | "org_full" | "org_rescan" | "discovery";
      job_status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
      org_role: "client_owner" | "client_viewer";
      report_status: "draft" | "published";
      result_status: "ok" | "unreachable" | "blocked" | "error";
      roadmap_effort: "easy_toggle" | "moderate" | "project";
      roadmap_owner:
        "you" | "it_company" | "hosting_provider" | "software_vendor";
      roadmap_status: "not_started" | "in_progress" | "done";
      target_protocol: "https" | "smtp" | "ssh";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      alert_kind: [
        "became_pq_ready",
        "regressed",
        "cert_expiring",
        "new_subdomain",
        "unreachable",
      ],
      approval_status: ["pending", "approved", "rejected"],
      domain_source: ["manual", "ct_discovered"],
      finding_priority: ["fix_now", "plan_this_year", "monitor", "ask_vendor"],
      job_kind: ["free_check", "org_full", "org_rescan", "discovery"],
      job_status: ["queued", "running", "succeeded", "failed", "cancelled"],
      org_role: ["client_owner", "client_viewer"],
      report_status: ["draft", "published"],
      result_status: ["ok", "unreachable", "blocked", "error"],
      roadmap_effort: ["easy_toggle", "moderate", "project"],
      roadmap_owner: [
        "you",
        "it_company",
        "hosting_provider",
        "software_vendor",
      ],
      roadmap_status: ["not_started", "in_progress", "done"],
      target_protocol: ["https", "smtp", "ssh"],
    },
  },
} as const;
