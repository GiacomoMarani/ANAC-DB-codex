// Generato automaticamente da .github/workflows/db-types.yml (supabase gen types) — non modificare a mano.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      aggiudicatari: {
        Row: {
          cig: string
          codice_cpv: string | null
          codice_fiscale: string
          created_at: string | null
          data_aggiudicazione: string | null
          denominazione: string | null
          descrizione_cpv: string | null
          id: number
          importo_aggiudicazione: number | null
          oggetto_gara: string | null
          provincia: string | null
          ruolo: string | null
          tipo_soggetto: string | null
        }
        ComputedFields: never
        Insert: {
          cig: string
          codice_cpv?: string | null
          codice_fiscale: string
          created_at?: string | null
          data_aggiudicazione?: string | null
          denominazione?: string | null
          descrizione_cpv?: string | null
          id?: number
          importo_aggiudicazione?: number | null
          oggetto_gara?: string | null
          provincia?: string | null
          ruolo?: string | null
          tipo_soggetto?: string | null
        }
        Update: {
          cig?: string
          codice_cpv?: string | null
          codice_fiscale?: string
          created_at?: string | null
          data_aggiudicazione?: string | null
          denominazione?: string | null
          descrizione_cpv?: string | null
          id?: number
          importo_aggiudicazione?: number | null
          oggetto_gara?: string | null
          provincia?: string | null
          ruolo?: string | null
          tipo_soggetto?: string | null
        }
        Relationships: []
      }
      cig: {
        Row: {
          anac_id_avviso: string | null
          cig: string
          cpv_code: string | null
          cpv_divisione: string | null
          data_pubblicazione: string | null
          data_scadenza_offerta: string | null
          denominazione_amministrazione_appaltante: string | null
          descrizione_cpv: string | null
          esito: string | null
          id: number
          importo_lotto: number | null
          oggetto_gara: string | null
          oggetto_principale_contratto: string | null
          provincia: string | null
          provincia_norm: string | null
          regione: string | null
          sezione_regionale: string | null
          stato: string | null
        }
        ComputedFields: never
        Insert: {
          anac_id_avviso?: string | null
          cig: string
          cpv_code?: string | null
          cpv_divisione?: never
          data_pubblicazione?: string | null
          data_scadenza_offerta?: string | null
          denominazione_amministrazione_appaltante?: string | null
          descrizione_cpv?: string | null
          esito?: string | null
          id?: number
          importo_lotto?: number | null
          oggetto_gara?: string | null
          oggetto_principale_contratto?: string | null
          provincia?: string | null
          provincia_norm?: string | null
          regione?: string | null
          sezione_regionale?: string | null
          stato?: string | null
        }
        Update: {
          anac_id_avviso?: string | null
          cig?: string
          cpv_code?: string | null
          cpv_divisione?: never
          data_pubblicazione?: string | null
          data_scadenza_offerta?: string | null
          denominazione_amministrazione_appaltante?: string | null
          descrizione_cpv?: string | null
          esito?: string | null
          id?: number
          importo_lotto?: number | null
          oggetto_gara?: string | null
          oggetto_principale_contratto?: string | null
          provincia?: string | null
          provincia_norm?: string | null
          regione?: string | null
          sezione_regionale?: string | null
          stato?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cig_cpv_code_fkey"
            columns: ["cpv_code"]
            isOneToOne: false
            referencedRelation: "cpv_vocabolario"
            referencedColumns: ["code"]
          },
        ]
      }
      cpv_vocabolario: {
        Row: {
          check_digit: string | null
          code: string
          divisione: string
          label_it: string
          label_norm: string | null
          livello: number
          parent_code: string | null
        }
        ComputedFields: never
        Insert: {
          check_digit?: string | null
          code: string
          divisione: string
          label_it: string
          label_norm?: never
          livello: number
          parent_code?: string | null
        }
        Update: {
          check_digit?: string | null
          code?: string
          divisione?: string
          label_it?: string
          label_norm?: never
          livello?: number
          parent_code?: string | null
        }
        Relationships: []
      }
      esiti_caricamenti: {
        Row: {
          caricato_il: string
          esiti: number
          mese: string
          vincite: number
        }
        ComputedFields: never
        Insert: {
          caricato_il?: string
          esiti: number
          mese: string
          vincite: number
        }
        Update: {
          caricato_il?: string
          esiti?: number
          mese?: string
          vincite?: number
        }
        Relationships: []
      }
      esiti_lotti: {
        Row: {
          centrale_key: string | null
          cig: string
          data: string
          divisione: string
          ente_key: string
          importo_aggiudicazione: number | null
          importo_lotto: number
          minor_prezzo: boolean | null
          offerte: number
          oggetto: string | null
          ribasso: number
          vincitori: string | null
        }
        ComputedFields: never
        Insert: {
          centrale_key?: string | null
          cig: string
          data: string
          divisione: string
          ente_key: string
          importo_aggiudicazione?: number | null
          importo_lotto: number
          minor_prezzo?: boolean | null
          offerte: number
          oggetto?: string | null
          ribasso: number
          vincitori?: string | null
        }
        Update: {
          centrale_key?: string | null
          cig?: string
          data?: string
          divisione?: string
          ente_key?: string
          importo_aggiudicazione?: number | null
          importo_lotto?: number
          minor_prezzo?: boolean | null
          offerte?: number
          oggetto?: string | null
          ribasso?: number
          vincitori?: string | null
        }
        Relationships: []
      }
      geo_luoghi: {
        Row: {
          nome_norm: string
          provincia: string | null
          regione: string
        }
        ComputedFields: never
        Insert: {
          nome_norm: string
          provincia?: string | null
          regione: string
        }
        Update: {
          nome_norm?: string
          provincia?: string | null
          regione?: string
        }
        Relationships: []
      }
      intl_tenders: {
        Row: {
          come_candidarsi: string | null
          country: string | null
          descrizione: string | null
          destinatari: string | null
          dimensione_impresa: string | null
          ente: string | null
          fts: unknown
          id: string
          importo_max: number | null
          intl_created_at: string | null
          link: string | null
          regione_richiesta: string | null
          scadenza: string | null
          settori: string | null
          slug: string | null
          source: string
          synced_at: string | null
          tender_type: string | null
          titolo: string | null
        }
        ComputedFields: never
        Insert: {
          come_candidarsi?: string | null
          country?: string | null
          descrizione?: string | null
          destinatari?: string | null
          dimensione_impresa?: string | null
          ente?: string | null
          fts?: never
          id: string
          importo_max?: number | null
          intl_created_at?: string | null
          link?: string | null
          regione_richiesta?: string | null
          scadenza?: string | null
          settori?: string | null
          slug?: string | null
          source: string
          synced_at?: string | null
          tender_type?: string | null
          titolo?: string | null
        }
        Update: {
          come_candidarsi?: string | null
          country?: string | null
          descrizione?: string | null
          destinatari?: string | null
          dimensione_impresa?: string | null
          ente?: string | null
          fts?: never
          id?: string
          importo_max?: number | null
          intl_created_at?: string | null
          link?: string | null
          regione_richiesta?: string | null
          scadenza?: string | null
          settori?: string | null
          slug?: string | null
          source?: string
          synced_at?: string | null
          tender_type?: string | null
          titolo?: string | null
        }
        Relationships: []
      }
      ita_tenders: {
        Row: {
          cig: string | null
          codice_cpv: string | null
          created_at: string | null
          data_pubblicazione: string | null
          data_scadenza: string | null
          descrizione: string | null
          fts: unknown
          id: number
          importo: number | null
          is_rettifica: boolean | null
          link_web: string | null
          luogo: string | null
          numero_gara: string | null
          oggetto: string | null
          provincia: string | null
          scraped_at: string | null
          sources: string
          stazione_appaltante: string | null
          tipo_procedura: string | null
        }
        ComputedFields: never
        Insert: {
          cig?: string | null
          codice_cpv?: string | null
          created_at?: string | null
          data_pubblicazione?: string | null
          data_scadenza?: string | null
          descrizione?: string | null
          fts?: never
          id: number
          importo?: number | null
          is_rettifica?: boolean | null
          link_web?: string | null
          luogo?: string | null
          numero_gara?: string | null
          oggetto?: string | null
          provincia?: string | null
          scraped_at?: string | null
          sources: string
          stazione_appaltante?: string | null
          tipo_procedura?: string | null
        }
        Update: {
          cig?: string | null
          codice_cpv?: string | null
          created_at?: string | null
          data_pubblicazione?: string | null
          data_scadenza?: string | null
          descrizione?: string | null
          fts?: never
          id?: number
          importo?: number | null
          is_rettifica?: boolean | null
          link_web?: string | null
          luogo?: string | null
          numero_gara?: string | null
          oggetto?: string | null
          provincia?: string | null
          scraped_at?: string | null
          sources?: string
          stazione_appaltante?: string | null
          tipo_procedura?: string | null
        }
        Relationships: []
      }
      leads: {
        Row: {
          cognome: string | null
          created_at: string | null
          email: string
          id: number
          nome: string | null
          source: string | null
          tender_id: string | null
        }
        ComputedFields: never
        Insert: {
          cognome?: string | null
          created_at?: string | null
          email: string
          id?: never
          nome?: string | null
          source?: string | null
          tender_id?: string | null
        }
        Update: {
          cognome?: string | null
          created_at?: string | null
          email?: string
          id?: never
          nome?: string | null
          source?: string | null
          tender_id?: string | null
        }
        Relationships: []
      }
      partecipanti: {
        Row: {
          cig: string
          codice_cpv: string | null
          codice_fiscale: string
          created_at: string | null
          denominazione: string | null
          descrizione_cpv: string | null
          id: number
          id_aggiudicazione: string | null
          oggetto_gara: string | null
          provincia: string | null
          ruolo: string | null
          tipo_soggetto: string | null
        }
        ComputedFields: never
        Insert: {
          cig: string
          codice_cpv?: string | null
          codice_fiscale: string
          created_at?: string | null
          denominazione?: string | null
          descrizione_cpv?: string | null
          id?: number
          id_aggiudicazione?: string | null
          oggetto_gara?: string | null
          provincia?: string | null
          ruolo?: string | null
          tipo_soggetto?: string | null
        }
        Update: {
          cig?: string
          codice_cpv?: string | null
          codice_fiscale?: string
          created_at?: string | null
          denominazione?: string | null
          descrizione_cpv?: string | null
          id?: number
          id_aggiudicazione?: string | null
          oggetto_gara?: string | null
          provincia?: string | null
          ruolo?: string | null
          tipo_soggetto?: string | null
        }
        Relationships: []
      }
      storico_vincite: {
        Row: {
          cod_fisc: string
          cpv3: string
          importo_totale: number | null
          lotti: number
          prima_data: string | null
          stazione_appaltante: string
          ultima_data: string | null
        }
        ComputedFields: never
        Insert: {
          cod_fisc: string
          cpv3: string
          importo_totale?: number | null
          lotti: number
          prima_data?: string | null
          stazione_appaltante: string
          ultima_data?: string | null
        }
        Update: {
          cod_fisc?: string
          cpv3?: string
          importo_totale?: number | null
          lotti?: number
          prima_data?: string | null
          stazione_appaltante?: string
          ultima_data?: string | null
        }
        Relationships: []
      }
      telemetry_pings: {
        Row: {
          hostname: string
          id: number
          received_at: string | null
          version: string | null
          watermark: string
        }
        ComputedFields: never
        Insert: {
          hostname: string
          id?: never
          received_at?: string | null
          version?: string | null
          watermark: string
        }
        Update: {
          hostname?: string
          id?: never
          received_at?: string | null
          version?: string | null
          watermark?: string
        }
        Relationships: []
      }
      vincite_lotti: {
        Row: {
          cig: string
          cod_fisc: string
          cpv3: string
          data: string | null
          importo: number
          stazione_appaltante: string
        }
        ComputedFields: never
        Insert: {
          cig: string
          cod_fisc: string
          cpv3: string
          data?: string | null
          importo: number
          stazione_appaltante: string
        }
        Update: {
          cig?: string
          cod_fisc?: string
          cpv3?: string
          data?: string | null
          importo?: number
          stazione_appaltante?: string
        }
        Relationships: []
      }
    }
    Views: {
      imprese_nomi: {
        Row: {
          cod_fisc: string | null
          denominazione: string | null
          lotti: number | null
          nome_norm: string | null
          nucleo: string | null
        }
        Relationships: []
      }
      cig_gare: {
        Row: {
          anac_id_avviso: string | null
          cig: string | null
          cpv_code: string | null
          cpv_divisione: string | null
          cpv_label: string | null
          data_pubblicazione: string | null
          data_scadenza_offerta: string | null
          denominazione_amministrazione_appaltante: string | null
          descrizione_cpv: string | null
          importo_lotto: number | null
          oggetto_gara: string | null
          oggetto_principale_contratto: string | null
          provincia: string | null
          provincia_norm: string | null
          regione: string | null
          sezione_regionale: string | null
          stato: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "cig_cpv_code_fkey"
            columns: ["cpv_code"]
            isOneToOne: false
            referencedRelation: "cpv_vocabolario"
            referencedColumns: ["code"]
          },
        ]
      }
      imprese_nomi: {
        Row: {
          cod_fisc: string | null
          denominazione: string | null
          lotti: number | null
          nome_norm: string | null
          nucleo: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      aggiorna_storico_vincite: {
        Args: { imprese: string[] }
        Returns: undefined
      }
      cerca_imprese: {
        Args: { n?: number; q: string }
        Returns: {
          cod_fisc: string
          denominazione: string
          lotti: number
        }[]
      }
      norm_txt: { Args: { t: string }; Returns: string }
      refresh_imprese_nomi: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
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
  public: {
    Enums: {},
  },
} as const
