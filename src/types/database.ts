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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      crm_chat_messages: {
        Row: { id: number; sender_id: string; recipient_id: string | null; body: string; created_at: string }
        ComputedFields: never
        Insert: never
        Update: never
        Relationships: []
      }
      activity_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          module: string
          record_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          module: string
          record_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          module?: string
          record_id?: string | null
        }
        Relationships: []
      }
      business_settings: {
        Row: {
          setting_key: string
          setting_value: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          setting_key: string
          setting_value: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          setting_key?: string
          setting_value?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      customers: {
        Row: {
          address: string | null
          company: string | null
          created_at: string
          created_by: string | null
          customer_code: string
          customer_type: string
          email: string | null
          id: string
          internet_package: string | null
          internet_provider: string | null
          name: string
          notes: string | null
          phone: string | null
          telegram: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          company?: string | null
          created_at?: string
          created_by?: string | null
          customer_code: string
          customer_type?: string
          email?: string | null
          id?: string
          internet_package?: string | null
          internet_provider?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          telegram?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          company?: string | null
          created_at?: string
          created_by?: string | null
          customer_code?: string
          customer_type?: string
          email?: string | null
          id?: string
          internet_package?: string | null
          internet_provider?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          telegram?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          product_id: string | null
          transfer_fee: number
          amount: number
          category: string
          created_at: string
          created_by: string | null
          currency_code: string
          description: string
          division: string
          expense_date: string
          expense_number: string
          id: string
          notes: string | null
          payment_method: string
          payment_status: string
          reference: string | null
          updated_at: string
          vendor: string | null
        }
        ComputedFields: never
        Insert: {
          transfer_fee?: number
          product_id?: string | null
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          currency_code?: string
          description: string
          division?: string
          expense_date?: string
          expense_number: string
          id?: string
          notes?: string | null
          payment_method?: string
          payment_status?: string
          reference?: string | null
          updated_at?: string
          vendor?: string | null
        }
        Update: {
          transfer_fee?: number
          product_id?: string | null
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          currency_code?: string
          description?: string
          division?: string
          expense_date?: string
          expense_number?: string
          id?: string
          notes?: string | null
          payment_method?: string
          payment_status?: string
          reference?: string | null
          updated_at?: string
          vendor?: string | null
        }
        Relationships: [{ foreignKeyName: "expenses_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["id"] }]
      }
      financial_transactions: {
        Row: {
          expense_transfer_fee: number | null
          actor_id: string | null
          amount: number
          created_at: string
          currency_code: string
          description: string | null
          direction: string
          event_key: string
          event_type: string
          id: string
          occurred_on: string
          source_id: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          expense_transfer_fee?: number | null
          actor_id?: string | null
          amount: number
          created_at?: string
          currency_code?: string
          description?: string | null
          direction: string
          event_key: string
          event_type: string
          id?: string
          occurred_on?: string
          source_id: string
          source_table: string
        }
        Update: {
          expense_transfer_fee?: number | null
          actor_id?: string | null
          amount?: number
          created_at?: string
          currency_code?: string
          description?: string | null
          direction?: string
          event_key?: string
          event_type?: string
          id?: string
          occurred_on?: string
          source_id?: string
          source_table?: string
        }
        Relationships: []
      }
      order_items: {
        Row: {
          created_at: string
          division: string
          id: string
          item_name: string
          line_total: number
          order_id: string
          price_id: string | null
          product_id: string | null
          quantity: number
          sku_snapshot: string | null
          unit_cost: number | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          division?: string
          id?: string
          item_name: string
          line_total: number
          order_id: string
          price_id?: string | null
          product_id?: string | null
          quantity?: number
          sku_snapshot?: string | null
          unit_cost?: number | null
          unit_price: number
        }
        Update: {
          created_at?: string
          division?: string
          id?: string
          item_name?: string
          line_total?: number
          order_id?: string
          price_id?: string | null
          product_id?: string | null
          quantity?: number
          sku_snapshot?: string | null
          unit_cost?: number | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_price_id_fkey"
            columns: ["price_id"]
            isOneToOne: false
            referencedRelation: "product_prices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          created_at: string
          created_by: string | null
          currency_code: string
          customer_id: string | null
          discount_amount: number
          due_date: string | null
          id: string
          notes: string | null
          order_date: string
          order_number: string
          status: string
          subtotal: number
          total_amount: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          currency_code?: string
          customer_id?: string | null
          discount_amount?: number
          due_date?: string | null
          id?: string
          notes?: string | null
          order_date?: string
          order_number: string
          status?: string
          subtotal?: number
          total_amount?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency_code?: string
          customer_id?: string | null
          discount_amount?: number
          due_date?: string | null
          id?: string
          notes?: string | null
          order_date?: string
          order_number?: string
          status?: string
          subtotal?: number
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          currency_code: string
          id: string
          notes: string | null
          order_id: string
          payment_date: string
          payment_method: string
          received_by: string | null
          reference: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          currency_code?: string
          id?: string
          notes?: string | null
          order_id: string
          payment_date?: string
          payment_method?: string
          received_by?: string | null
          reference?: string | null
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency_code?: string
          id?: string
          notes?: string | null
          order_id?: string
          payment_date?: string
          payment_method?: string
          received_by?: string | null
          reference?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      product_prices: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          currency_code: string
          data_allowance: string | null
          effective_from: string
          effective_until: string | null
          id: string
          is_active: boolean
          label: string
          price_code: string
          product_id: string
          validity_days: number | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          data_allowance?: string | null
          effective_from?: string
          effective_until?: string | null
          id?: string
          is_active?: boolean
          label: string
          price_code: string
          product_id: string
          validity_days?: number | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          currency_code?: string
          data_allowance?: string | null
          effective_from?: string
          effective_until?: string | null
          id?: string
          is_active?: boolean
          label?: string
          price_code?: string
          product_id?: string
          validity_days?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: string | null
          created_at: string
          created_by: string | null
          description: string | null
          division: string
          id: string
          is_active: boolean
          name: string
          sku: string
          stock_quantity: number
          track_stock: boolean
          unit_cost: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          division?: string
          id?: string
          is_active?: boolean
          name: string
          sku: string
          stock_quantity?: number
          track_stock?: boolean
          unit_cost?: number | null
          updated_at?: string
        }
        Update: {
          category?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          division?: string
          id?: string
          is_active?: boolean
          name?: string
          sku?: string
          stock_quantity?: number
          track_stock?: boolean
          unit_cost?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          is_active: boolean
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          id: string
          is_active?: boolean
          role?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          is_active?: boolean
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      refunds: {
        Row: {
          amount: number
          created_at: string
          id: string
          order_id: string
          payment_id: string | null
          processed_by: string | null
          reason: string | null
          refund_date: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          order_id: string
          payment_id?: string | null
          processed_by?: string | null
          reason?: string | null
          refund_date?: string
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          order_id?: string
          payment_id?: string | null
          processed_by?: string | null
          reason?: string | null
          refund_date?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          connection_type: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          data_allowance: string | null
          expiry_date: string
          id: string
          internet_package: string | null
          notes: string | null
          order_item_id: string | null
          parser_version: string | null
          plan_name: string
          provider_order_id: string
          raw_import_text: string | null
          selling_price: number
          start_date: string
          status: string
          updated_at: string
          usage_url: string | null
        }
        ComputedFields: never
        Insert: {
          connection_type?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          data_allowance?: string | null
          expiry_date: string
          id?: string
          internet_package?: string | null
          notes?: string | null
          order_item_id?: string | null
          parser_version?: string | null
          plan_name: string
          provider_order_id: string
          raw_import_text?: string | null
          selling_price?: number
          start_date?: string
          status?: string
          updated_at?: string
          usage_url?: string | null
        }
        Update: {
          connection_type?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          data_allowance?: string | null
          expiry_date?: string
          id?: string
          internet_package?: string | null
          notes?: string | null
          order_item_id?: string | null
          parser_version?: string | null
          plan_name?: string
          provider_order_id?: string
          raw_import_text?: string | null
          selling_price?: number
          start_date?: string
          status?: string
          updated_at?: string
          usage_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: false
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      vpn_imports: {
        Row: {
          created_at: string
          id: string
          imported_by: string | null
          parsed_payload: NonNullable<Json>
          parser_version: string
          provider_order_id: string
          raw_text: string
          status: string
          subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          imported_by?: string | null
          parsed_payload: NonNullable<Json>
          parser_version: string
          provider_order_id: string
          raw_text: string
          status?: string
          subscription_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          imported_by?: string | null
          parsed_payload?: NonNullable<Json>
          parser_version?: string
          provider_order_id?: string
          raw_text?: string
          status?: string
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vpn_imports_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      crm_chat_read_status: {Args:{p_message_ids:number[]};Returns:{message_id:number;read_count:number;recipient_count:number}[]}
      crm_chat_mark_visible: {Args:{p_message_ids:number[]};Returns:undefined}
      crm_chat_avatars: {Args:Record<PropertyKey,never>;Returns:{user_id:string;avatar_path:string}[]}
      crm_set_own_display_name: { Args: { p_name: string }; Returns: string }
      crm_authorize_password_change: { Args: { p_target?: string | null }; Returns: string }
      crm_staff_performance_daily: { Args: { p_from: string; p_to: string }; Returns: Json }
      crm_staff_performance: {
        Args: { p_months?: number }
        Returns: { month_key: string; actor_id: string | null; display_name: string; total_events: number; new_entries: number; customers_created: number; orders_created: number; expenses_created: number; subscriptions_created: number; products_created: number }[]
      }
      crm_customer_attribution: {
        Args: { p_customer_ids: string[] }
        Returns: { customer_id: string; created_by_name: string; created_at: string; last_edited_by_name: string; last_edited_at: string | null }[]
      }
      crm_chat_roster: {
        Args: Record<PropertyKey, never>
        Returns: { user_id: string; display_name: string; unread_count: number; last_seen: string | null; online: boolean }[]
      }
      crm_chat_heartbeat: { Args: Record<PropertyKey, never>; Returns: undefined }
      crm_chat_unread: {
        Args: Record<PropertyKey, never>
        Returns: { thread_user_id: string | null; unread_count: number }[]
      }
      crm_chat_history: {
        Args: { p_thread_user_id?: string | null; p_before_id?: number | null; p_limit?: number }
        Returns: { id: number; sender_id: string; sender_name: string; recipient_id: string | null; body: string; created_at: string }[]
      }
      crm_chat_send: {
        Args: { p_recipient_id: string | null; p_body: string }
        Returns: number
      }
      crm_chat_mark_read: {
        Args: { p_thread_user_id: string | null; p_through_id: number }
        Returns: undefined
      }
      crm_catalog_costs: {
        Args: { p_product_ids: string[] }
        Returns: { id: string; unit_cost: number | null }[]
      }
      crm_order_item_costs: {
        Args: { p_item_ids: string[] }
        Returns: { id: string; unit_cost: number | null }[]
      }
      current_user_is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      create_expense_with_product: {
        Args: { p_expense_number: string; p_category: string; p_division: string; p_description: string; p_amount: number; p_expense_date: string; p_vendor: string; p_is_paid: boolean; p_transfer_fee: number; p_product_id: string | null }
        Returns: string
      }
      edit_expense_with_product: {
        Args: { p_expense_id: string; p_expected_updated_at: string; p_description: string; p_amount: number; p_expense_date: string; p_category: string; p_division: string; p_vendor: string; p_payment_status: string; p_transfer_fee: number; p_product_id: string | null }
        Returns: undefined
      }
      create_expense_with_fee: {
        Args: { p_expense_number: string; p_category: string; p_division: string; p_description: string; p_amount: number; p_expense_date: string; p_vendor: string; p_is_paid: boolean; p_transfer_fee: number }
        Returns: string
      }
      edit_expense_with_fee: {
        Args: { p_expense_id: string; p_expected_updated_at: string; p_description: string; p_amount: number; p_expense_date: string; p_category: string; p_division: string; p_vendor: string; p_payment_status: string; p_transfer_fee: number }
        Returns: undefined
      }
      edit_expense: {
        Args: {
          p_expense_id: string
          p_expected_updated_at: string
          p_description: string
          p_amount: number
          p_expense_date: string
          p_category: string
          p_division: string
          p_vendor: string
          p_payment_status: string
        }
        Returns: undefined
      }
      create_expense: {
        Args: {
          p_amount: number
          p_category: string
          p_description: string
          p_division: string
          p_expense_date?: string
          p_expense_number: string
          p_is_paid?: boolean
          p_notes?: string
          p_payment_method?: string
          p_reference?: string
          p_vendor?: string
        }
        Returns: string
      }
      create_order_with_items: {
        Args: {
          p_customer_id: string
          p_discount_amount?: number
          p_items: Json
          p_order_date?: string
          p_order_number: string
          p_payment_amount?: number
          p_payment_method?: string
          p_payment_reference?: string
        }
        Returns: string
      }
      create_refund: {
        Args: {
          p_amount: number
          p_order_id: string
          p_payment_id?: string
          p_reason?: string
          p_refund_date?: string
        }
        Returns: string
      }
      import_vpn_sale_with_ip: {
        Args: {
          p_connection_type: string
          p_customer_name: string
          p_data_allowance: string
          p_expiry_date: string
          p_package_name: string
          p_payment_method?: string
          p_payment_received?: boolean
          p_lk_ip?: boolean
          p_provider_order_id: string
          p_raw_text: string
          p_usage_url: string
        }
        Returns: string
      }
      import_vpn_sale: {
        Args: {
          p_connection_type: string
          p_customer_name: string
          p_data_allowance: string
          p_expiry_date: string
          p_package_name: string
          p_payment_method?: string
          p_payment_received?: boolean
          p_provider_order_id: string
          p_raw_text: string
          p_usage_url: string
        }
        Returns: string
      }
      mark_expense_paid: {
        Args: {
          p_expense_id: string
          p_payment_date?: string
          p_payment_method?: string
          p_reference?: string
        }
        Returns: undefined
      }
      record_order_payment: {
        Args: {
          p_amount: number
          p_order_id: string
          p_payment_date?: string
          p_payment_method?: string
          p_reference?: string
        }
        Returns: string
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
