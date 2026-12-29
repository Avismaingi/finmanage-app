export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          created_at: string
          display_name: string
          external_id: string | null
          id: string
          kind: Database["public"]["Enums"]["account_kind"]
          last_synced_at: string | null
          status: Database["public"]["Enums"]["account_status"]
          updated_at: string
          user_id: string
          vendor: string
        }
        Insert: {
          created_at?: string
          display_name: string
          external_id?: string | null
          id?: string
          kind: Database["public"]["Enums"]["account_kind"]
          last_synced_at?: string | null
          status?: Database["public"]["Enums"]["account_status"]
          updated_at?: string
          user_id: string
          vendor: string
        }
        Update: {
          created_at?: string
          display_name?: string
          external_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["account_kind"]
          last_synced_at?: string | null
          status?: Database["public"]["Enums"]["account_status"]
          updated_at?: string
          user_id?: string
          vendor?: string
        }
        Relationships: []
      }
      card_statements: {
        Row: {
          account_id: string
          created_at: string
          due_date: string
          id: string
          min_due: number | null
          paid_at: string | null
          pdf_ref: string | null
          period_end: string
          period_start: string
          total_due: number
        }
        Insert: {
          account_id: string
          created_at?: string
          due_date: string
          id?: string
          min_due?: number | null
          paid_at?: string | null
          pdf_ref?: string | null
          period_end: string
          period_start: string
          total_due: number
        }
        Update: {
          account_id?: string
          created_at?: string
          due_date?: string
          id?: string
          min_due?: number | null
          paid_at?: string | null
          pdf_ref?: string | null
          period_end?: string
          period_start?: string
          total_due?: number
        }
        Relationships: [
          {
            foreignKeyName: "card_statements_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          icon: string | null
          id: string
          is_system: boolean
          name: string
          parent_id: string | null
          user_id: string | null
        }
        Insert: {
          icon?: string | null
          id?: string
          is_system?: boolean
          name: string
          parent_id?: string | null
          user_id?: string | null
        }
        Update: {
          icon?: string | null
          id?: string
          is_system?: boolean
          name?: string
          parent_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      concepts: {
        Row: {
          audio_blurb: string | null
          body_md: string
          created_at: string
          id: string
          level: number
          prerequisites: string[]
          slug: string
          title: string
        }
        Insert: {
          audio_blurb?: string | null
          body_md: string
          created_at?: string
          id?: string
          level?: number
          prerequisites?: string[]
          slug: string
          title: string
        }
        Update: {
          audio_blurb?: string | null
          body_md?: string
          created_at?: string
          id?: string
          level?: number
          prerequisites?: string[]
          slug?: string
          title?: string
        }
        Relationships: []
      }
      credentials: {
        Row: {
          account_id: string
          ciphertext: string
          created_at: string
          expires_at: string | null
          id: string
          key_version: number
          nonce: string
          updated_at: string
        }
        Insert: {
          account_id: string
          ciphertext: string
          created_at?: string
          expires_at?: string | null
          id?: string
          key_version?: number
          nonce: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          ciphertext?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          key_version?: number
          nonce?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "credentials_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      holdings_snapshots: {
        Row: {
          account_id: string
          as_of_date: string
          avg_price: number
          created_at: string
          id: string
          instrument_id: string
          ltp: number | null
          market_value: number | null
          qty: number
          source: string
          unrealised_pnl: number | null
        }
        Insert: {
          account_id: string
          as_of_date: string
          avg_price: number
          created_at?: string
          id?: string
          instrument_id: string
          ltp?: number | null
          market_value?: number | null
          qty: number
          source?: string
          unrealised_pnl?: number | null
        }
        Update: {
          account_id?: string
          as_of_date?: string
          avg_price?: number
          created_at?: string
          id?: string
          instrument_id?: string
          ltp?: number | null
          market_value?: number | null
          qty?: number
          source?: string
          unrealised_pnl?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "holdings_snapshots_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "holdings_snapshots_instrument_id_fkey"
            columns: ["instrument_id"]
            isOneToOne: false
            referencedRelation: "instruments"
            referencedColumns: ["id"]
          },
        ]
      }
      ingestion_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: string
          items_in: number
          items_new: number
          source: string
          started_at: string
          status: Database["public"]["Enums"]["run_status"]
          user_id: string | null
        }
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: string
          items_in?: number
          items_new?: number
          source: string
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          user_id?: string | null
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: string
          items_in?: number
          items_new?: number
          source?: string
          started_at?: string
          status?: Database["public"]["Enums"]["run_status"]
          user_id?: string | null
        }
        Relationships: []
      }
      instruments: {
        Row: {
          aliases: string[]
          amfi_code: string | null
          created_at: string
          exchange: string | null
          id: string
          industry: string | null
          isin: string | null
          kind: Database["public"]["Enums"]["instrument_kind"]
          name: string
          sector: string | null
          symbol: string
          updated_at: string
          yahoo_ticker: string | null
        }
        Insert: {
          aliases?: string[]
          amfi_code?: string | null
          created_at?: string
          exchange?: string | null
          id?: string
          industry?: string | null
          isin?: string | null
          kind: Database["public"]["Enums"]["instrument_kind"]
          name: string
          sector?: string | null
          symbol: string
          updated_at?: string
          yahoo_ticker?: string | null
        }
        Update: {
          aliases?: string[]
          amfi_code?: string | null
          created_at?: string
          exchange?: string | null
          id?: string
          industry?: string | null
          isin?: string | null
          kind?: Database["public"]["Enums"]["instrument_kind"]
          name?: string
          sector?: string | null
          symbol?: string
          updated_at?: string
          yahoo_ticker?: string | null
        }
        Relationships: []
      }
      merchant_rules: {
        Row: {
          category_id: string | null
          created_at: string
          id: string
          merchant: string
          pattern: string
          priority: number
          user_id: string
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          id?: string
          merchant: string
          pattern: string
          priority?: number
          user_id: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          id?: string
          merchant?: string
          pattern?: string
          priority?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchant_rules_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      news_items: {
        Row: {
          created_at: string
          id: string
          published_at: string
          raw_hash: string
          sentiment: number | null
          source: string
          summary: string | null
          tickers: string[]
          title: string
          topics: string[]
          url: string
        }
        Insert: {
          created_at?: string
          id?: string
          published_at: string
          raw_hash: string
          sentiment?: number | null
          source: string
          summary?: string | null
          tickers?: string[]
          title: string
          topics?: string[]
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          published_at?: string
          raw_hash?: string
          sentiment?: number | null
          source?: string
          summary?: string | null
          tickers?: string[]
          title?: string
          topics?: string[]
          url?: string
        }
        Relationships: []
      }
      oauth_states: {
        Row: {
          created_at: string
          state: string
          user_id: string
          vendor: string
        }
        Insert: {
          created_at?: string
          state: string
          user_id: string
          vendor: string
        }
        Update: {
          created_at?: string
          state?: string
          user_id?: string
          vendor?: string
        }
        Relationships: []
      }
      podcast_feeds: {
        Row: {
          created_at: string
          rotated_at: string | null
          token: string
          user_id: string
        }
        Insert: {
          created_at?: string
          rotated_at?: string | null
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          rotated_at?: string | null
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      prices_daily: {
        Row: {
          close: number
          date: string
          high: number | null
          instrument_id: string
          low: number | null
          open: number | null
          source: string
          volume: number | null
        }
        Insert: {
          close: number
          date: string
          high?: number | null
          instrument_id: string
          low?: number | null
          open?: number | null
          source: string
          volume?: number | null
        }
        Update: {
          close?: number
          date?: string
          high?: number | null
          instrument_id?: string
          low?: number | null
          open?: number | null
          source?: string
          volume?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "prices_daily_instrument_id_fkey"
            columns: ["instrument_id"]
            isOneToOne: false
            referencedRelation: "instruments"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      report_impacts: {
        Row: {
          direction: string | null
          id: string
          instrument_id: string | null
          news_item_id: string
          note: string | null
          report_id: string
        }
        Insert: {
          direction?: string | null
          id?: string
          instrument_id?: string | null
          news_item_id: string
          note?: string | null
          report_id: string
        }
        Update: {
          direction?: string | null
          id?: string
          instrument_id?: string | null
          news_item_id?: string
          note?: string | null
          report_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_impacts_instrument_id_fkey"
            columns: ["instrument_id"]
            isOneToOne: false
            referencedRelation: "instruments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_impacts_news_item_id_fkey"
            columns: ["news_item_id"]
            isOneToOne: false
            referencedRelation: "news_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_impacts_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "reports"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          audio_ref: string | null
          body_md: string | null
          created_at: string
          duration_s: number | null
          headline: string | null
          holdings_as_of: string | null
          id: string
          kind: Database["public"]["Enums"]["report_kind"]
          report_date: string
          script_text: string | null
          status: Database["public"]["Enums"]["report_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          audio_ref?: string | null
          body_md?: string | null
          created_at?: string
          duration_s?: number | null
          headline?: string | null
          holdings_as_of?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["report_kind"]
          report_date: string
          script_text?: string | null
          status?: Database["public"]["Enums"]["report_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          audio_ref?: string | null
          body_md?: string | null
          created_at?: string
          duration_s?: number | null
          headline?: string | null
          holdings_as_of?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["report_kind"]
          report_date?: string
          script_text?: string | null
          status?: Database["public"]["Enums"]["report_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      trades: {
        Row: {
          account_id: string
          created_at: string
          executed_at: string
          external_order_id: string | null
          fees: number
          id: string
          instrument_id: string
          price: number
          qty: number
          side: string
        }
        Insert: {
          account_id: string
          created_at?: string
          executed_at: string
          external_order_id?: string | null
          fees?: number
          id?: string
          instrument_id: string
          price: number
          qty: number
          side: string
        }
        Update: {
          account_id?: string
          created_at?: string
          executed_at?: string
          external_order_id?: string | null
          fees?: number
          id?: string
          instrument_id?: string
          price?: number
          qty?: number
          side?: string
        }
        Relationships: [
          {
            foreignKeyName: "trades_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trades_instrument_id_fkey"
            columns: ["instrument_id"]
            isOneToOne: false
            referencedRelation: "instruments"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          account_id: string
          amount: number
          category_id: string | null
          confidence: Database["public"]["Enums"]["txn_confidence"]
          created_at: string
          dedupe_hash: string
          direction: Database["public"]["Enums"]["txn_direction"]
          excluded: boolean
          id: string
          merchant_normalized: string | null
          merchant_raw: string | null
          needs_review: boolean
          notes: string | null
          recurring: boolean
          source: Database["public"]["Enums"]["txn_source"]
          source_ref: string | null
          statement_id: string | null
          txn_at: string
          updated_at: string
        }
        Insert: {
          account_id: string
          amount: number
          category_id?: string | null
          confidence?: Database["public"]["Enums"]["txn_confidence"]
          created_at?: string
          dedupe_hash: string
          direction: Database["public"]["Enums"]["txn_direction"]
          excluded?: boolean
          id?: string
          merchant_normalized?: string | null
          merchant_raw?: string | null
          needs_review?: boolean
          notes?: string | null
          recurring?: boolean
          source: Database["public"]["Enums"]["txn_source"]
          source_ref?: string | null
          statement_id?: string | null
          txn_at: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          amount?: number
          category_id?: string | null
          confidence?: Database["public"]["Enums"]["txn_confidence"]
          created_at?: string
          dedupe_hash?: string
          direction?: Database["public"]["Enums"]["txn_direction"]
          excluded?: boolean
          id?: string
          merchant_normalized?: string | null
          merchant_raw?: string | null
          needs_review?: boolean
          notes?: string | null
          recurring?: boolean
          source?: Database["public"]["Enums"]["txn_source"]
          source_ref?: string | null
          statement_id?: string | null
          txn_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_statement_id_fkey"
            columns: ["statement_id"]
            isOneToOne: false
            referencedRelation: "card_statements"
            referencedColumns: ["id"]
          },
        ]
      }
      user_concept_state: {
        Row: {
          concept_id: string
          quiz_score: number | null
          seen_at: string | null
          status: string
          user_id: string
        }
        Insert: {
          concept_id: string
          quiz_score?: number | null
          seen_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          concept_id?: string
          quiz_score?: number | null
          seen_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_concept_state_concept_id_fkey"
            columns: ["concept_id"]
            isOneToOne: false
            referencedRelation: "concepts"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      account_kind: "broker" | "credit_card" | "bank" | "mf_registrar"
      account_status: "connected" | "stale" | "disconnected" | "error"
      instrument_kind: "equity" | "etf" | "mf" | "bond" | "gold" | "cash"
      report_kind: "daily" | "weekly" | "event"
      report_status:
        | "pending"
        | "composed"
        | "synthesized"
        | "published"
        | "failed"
      run_status: "running" | "ok" | "partial" | "failed"
      txn_confidence: "provisional" | "confirmed"
      txn_direction: "debit" | "credit"
      txn_source: "email_alert" | "statement" | "manual" | "broker"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      account_kind: ["broker", "credit_card", "bank", "mf_registrar"],
      account_status: ["connected", "stale", "disconnected", "error"],
      instrument_kind: ["equity", "etf", "mf", "bond", "gold", "cash"],
      report_kind: ["daily", "weekly", "event"],
      report_status: [
        "pending",
        "composed",
        "synthesized",
        "published",
        "failed",
      ],
      run_status: ["running", "ok", "partial", "failed"],
      txn_confidence: ["provisional", "confirmed"],
      txn_direction: ["debit", "credit"],
      txn_source: ["email_alert", "statement", "manual", "broker"],
    },
  },
} as const

