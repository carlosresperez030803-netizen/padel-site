
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "booking_equipment": {
                  Row: {
                    "booking_id": string,"club_id": string,"item_id": string,"quantity": number,"unit_price_cents": number
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"club_id": string,"item_id": string,"quantity": number,"unit_price_cents": number
                  }
                  Update: {
                    "booking_id"?: string,"club_id"?: string,"item_id"?: string,"quantity"?: number,"unit_price_cents"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_equipment_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "booking_equipment_club_id_item_id_fkey"
      columns: ["club_id","item_id"]
isOneToOne: false
      referencedRelation: "equipment_items"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"booking_events": {
                  Row: {
                    "booking_id": string,"club_id": string,"created_at": string,"created_by": string | null,"from_status": Database["public"]['Enums']["booking_status"] | null,"id": string,"kind": string,"reason": string | null,"to_status": Database["public"]['Enums']["booking_status"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"club_id": string,"created_at"?: string,"created_by"?: string | null,"from_status"?: Database["public"]['Enums']["booking_status"] | null,"id"?: string,"kind": string,"reason"?: string | null,"to_status"?: Database["public"]['Enums']["booking_status"] | null
                  }
                  Update: {
                    "booking_id"?: string,"club_id"?: string,"created_at"?: string,"created_by"?: string | null,"from_status"?: Database["public"]['Enums']["booking_status"] | null,"id"?: string,"kind"?: string,"reason"?: string | null,"to_status"?: Database["public"]['Enums']["booking_status"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_events_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "booking_events_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "channel": Database["public"]['Enums']["booking_channel"],"class_id": string | null,"club_id": string,"court_id": string,"created_at": string,"created_by": string | null,"deposit_cents": number | null,"deposit_due_at": string | null,"discount_cents": number,"ends_at": string,"extras_cents": number,"fixed_slot_id": string | null,"folio": string | null,"hold_expires_at": string | null,"hold_retry_used": boolean,"hold_token_hash": string | null,"id": string,"occupied": unknown,"payment_status": Database["public"]['Enums']["payment_status"],"player_name": string | null,"player_phone": string | null,"price_cents": number,"promo_id": string | null,"public_token_hash": string | null,"release_reason": string | null,"starts_at": string,"status": Database["public"]['Enums']["booking_status"],"status_reason": string | null,"updated_at": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel": Database["public"]['Enums']["booking_channel"],"class_id"?: string | null,"club_id": string,"court_id": string,"created_at"?: string,"created_by"?: string | null,"deposit_cents"?: number | null,"deposit_due_at"?: string | null,"discount_cents"?: number,"ends_at": string,"extras_cents"?: number,"fixed_slot_id"?: string | null,"folio"?: string | null,"hold_expires_at"?: string | null,"hold_retry_used"?: boolean,"hold_token_hash"?: string | null,"id"?: string,"occupied": unknown,"payment_status"?: Database["public"]['Enums']["payment_status"],"player_name"?: string | null,"player_phone"?: string | null,"price_cents": number,"promo_id"?: string | null,"public_token_hash"?: string | null,"release_reason"?: string | null,"starts_at": string,"status"?: Database["public"]['Enums']["booking_status"],"status_reason"?: string | null,"updated_at"?: string,"venue_id": string
                  }
                  Update: {
                    "channel"?: Database["public"]['Enums']["booking_channel"],"class_id"?: string | null,"club_id"?: string,"court_id"?: string,"created_at"?: string,"created_by"?: string | null,"deposit_cents"?: number | null,"deposit_due_at"?: string | null,"discount_cents"?: number,"ends_at"?: string,"extras_cents"?: number,"fixed_slot_id"?: string | null,"folio"?: string | null,"hold_expires_at"?: string | null,"hold_retry_used"?: boolean,"hold_token_hash"?: string | null,"id"?: string,"occupied"?: unknown,"payment_status"?: Database["public"]['Enums']["payment_status"],"player_name"?: string | null,"player_phone"?: string | null,"price_cents"?: number,"promo_id"?: string | null,"public_token_hash"?: string | null,"release_reason"?: string | null,"starts_at"?: string,"status"?: Database["public"]['Enums']["booking_status"],"status_reason"?: string | null,"updated_at"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_class_id_fkey"
      columns: ["class_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_club_id_court_id_fkey"
      columns: ["club_id","court_id"]
isOneToOne: false
      referencedRelation: "courts"
      referencedColumns: ["club_id","id"]
    },{
      foreignKeyName: "bookings_club_id_venue_id_fkey"
      columns: ["club_id","venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["club_id","id"]
    },{
      foreignKeyName: "bookings_fixed_slot_id_fkey"
      columns: ["fixed_slot_id"]
isOneToOne: false
      referencedRelation: "fixed_slots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_promo_id_fkey"
      columns: ["promo_id"]
isOneToOne: false
      referencedRelation: "promotions"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_close_lines": {
                  Row: {
                    "close_id": string,"club_id": string,"declared_cents": number | null,"expected_cents": number,"method": Database["public"]['Enums']["payment_method"],"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "close_id": string,"club_id": string,"declared_cents"?: number | null,"expected_cents": number,"method": Database["public"]['Enums']["payment_method"],"note"?: string | null
                  }
                  Update: {
                    "close_id"?: string,"club_id"?: string,"declared_cents"?: number | null,"expected_cents"?: number,"method"?: Database["public"]['Enums']["payment_method"],"note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_close_lines_close_id_club_id_fkey"
      columns: ["close_id","club_id"]
isOneToOne: false
      referencedRelation: "cash_closes"
      referencedColumns: ["id","club_id"]
    }
                  ]
                },"cash_closes": {
                  Row: {
                    "business_date": string,"closed_at": string,"closed_by": string,"club_id": string,"id": string,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"closed_at"?: string,"closed_by": string,"club_id": string,"id"?: string,"note"?: string | null
                  }
                  Update: {
                    "business_date"?: string,"closed_at"?: string,"closed_by"?: string,"club_id"?: string,"id"?: string,"note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_closes_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"class_enrollments": {
                  Row: {
                    "class_id": string,"club_id": string,"code": string,"created_at": string,"id": string,"player_name": string,"player_phone": string,"session_date": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "class_id": string,"club_id": string,"code": string,"created_at"?: string,"id"?: string,"player_name": string,"player_phone": string,"session_date": string,"status"?: string
                  }
                  Update: {
                    "class_id"?: string,"club_id"?: string,"code"?: string,"created_at"?: string,"id"?: string,"player_name"?: string,"player_phone"?: string,"session_date"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "class_enrollments_club_id_class_id_fkey"
      columns: ["club_id","class_id"]
isOneToOne: false
      referencedRelation: "classes"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"club_identity": {
                  Row: { "club_id": string,"gallery": Json,"hero_image_url": string | null,"hero_lead": string | null,"hero_note": string | null,"hero_title": string | null,"instagram": string | null,"style": string,"updated_at": string }
                  ComputedFields: never
                  Insert: { "club_id": string,"gallery"?: Json,"hero_image_url"?: string | null,"hero_lead"?: string | null,"hero_note"?: string | null,"hero_title"?: string | null,"instagram"?: string | null,"style"?: string,"updated_at"?: string }
                  Update: { "club_id"?: string,"gallery"?: Json,"hero_image_url"?: string | null,"hero_lead"?: string | null,"hero_note"?: string | null,"hero_title"?: string | null,"instagram"?: string | null,"style"?: string,"updated_at"?: string }
                  Relationships: []
                },"club_kitchens": {
                  Row: { "accent_color": string | null,"club_id": string,"closes_at": string | null,"opens_at": string | null,"photo_url": string | null,"hours": string | null,"is_active": boolean,"name": string,"note": string | null,"tagline": string | null,"updated_at": string }
                  ComputedFields: never
                  Insert: { "accent_color"?: string | null,"club_id": string,"closes_at"?: string | null,"opens_at"?: string | null,"photo_url"?: string | null,"hours"?: string | null,"is_active"?: boolean,"name": string,"note"?: string | null,"tagline"?: string | null,"updated_at"?: string }
                  Update: { "accent_color"?: string | null,"club_id"?: string,"closes_at"?: string | null,"opens_at"?: string | null,"photo_url"?: string | null,"hours"?: string | null,"is_active"?: boolean,"name"?: string,"note"?: string | null,"tagline"?: string | null,"updated_at"?: string }
                  Relationships: []
                },"menu_items": {
                  Row: { "club_id": string,"created_at": string,"description": string | null,"id": string,"is_active": boolean,"name": string,"price_cents": number | null,"section": string,"sort": number }
                  ComputedFields: never
                  Insert: { "club_id": string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"price_cents"?: number | null,"section": string,"sort"?: number }
                  Update: { "club_id"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"price_cents"?: number | null,"section"?: string,"sort"?: number }
                  Relationships: []
                },"classes": {
                  Row: {
                    "capacity": number,"club_id": string,"coach": string,"court_id": string | null,"created_at": string,"duration_minutes": number,"id": string,"is_active": boolean,"level": string | null,"price_cents": number,"starts_at": string,"title": string,"venue_id": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"club_id": string,"coach": string,"court_id"?: string | null,"created_at"?: string,"duration_minutes": number,"id"?: string,"is_active"?: boolean,"level"?: string | null,"price_cents": number,"starts_at": string,"title": string,"venue_id": string,"weekday": number
                  }
                  Update: {
                    "capacity"?: number,"club_id"?: string,"coach"?: string,"court_id"?: string | null,"created_at"?: string,"duration_minutes"?: number,"id"?: string,"is_active"?: boolean,"level"?: string | null,"price_cents"?: number,"starts_at"?: string,"title"?: string,"venue_id"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "classes_club_id_court_id_fkey"
      columns: ["club_id","court_id"]
isOneToOne: false
      referencedRelation: "courts"
      referencedColumns: ["club_id","id"]
    },{
      foreignKeyName: "classes_club_id_venue_id_fkey"
      columns: ["club_id","venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"club_members": {
                  Row: {
                    "club_id": string,"created_at": string,"role": Database["public"]['Enums']["member_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "club_id": string,"created_at"?: string,"role": Database["public"]['Enums']["member_role"],"user_id": string
                  }
                  Update: {
                    "club_id"?: string,"created_at"?: string,"role"?: Database["public"]['Enums']["member_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "club_members_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"club_settings": {
                  Row: {
                    "allowed_durations_minutes": (number)[],"bank_clabe": string | null,"bank_holder": string | null,"bank_name": string | null,"buffer_minutes": number,"cancellation_policy": string | null,"club_id": string,"deposit_deadline_hours": number,"deposit_fixed_cents": number | null,"deposit_mode": Database["public"]['Enums']["deposit_mode"],"deposit_percent": number | null,"hold_minutes_reception": number,"hold_minutes_web": number,"hold_retry_once": boolean,"reschedule_hours": number,"reschedule_max": number,"slot_granularity_minutes": number,"transfer_instructions": string | null,"undo_seconds": number,"updated_at": string,"whatsapp_templates": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "allowed_durations_minutes"?: (number)[],"bank_clabe"?: string | null,"bank_holder"?: string | null,"bank_name"?: string | null,"buffer_minutes"?: number,"cancellation_policy"?: string | null,"club_id": string,"deposit_deadline_hours"?: number,"deposit_fixed_cents"?: number | null,"deposit_mode"?: Database["public"]['Enums']["deposit_mode"],"deposit_percent"?: number | null,"hold_minutes_reception"?: number,"hold_minutes_web"?: number,"hold_retry_once"?: boolean,"reschedule_hours"?: number,"reschedule_max"?: number,"slot_granularity_minutes"?: number,"transfer_instructions"?: string | null,"undo_seconds"?: number,"updated_at"?: string,"whatsapp_templates"?: NonNullable<Json>
                  }
                  Update: {
                    "allowed_durations_minutes"?: (number)[],"bank_clabe"?: string | null,"bank_holder"?: string | null,"bank_name"?: string | null,"buffer_minutes"?: number,"cancellation_policy"?: string | null,"club_id"?: string,"deposit_deadline_hours"?: number,"deposit_fixed_cents"?: number | null,"deposit_mode"?: Database["public"]['Enums']["deposit_mode"],"deposit_percent"?: number | null,"hold_minutes_reception"?: number,"hold_minutes_web"?: number,"hold_retry_once"?: boolean,"reschedule_hours"?: number,"reschedule_max"?: number,"slot_granularity_minutes"?: number,"transfer_instructions"?: string | null,"undo_seconds"?: number,"updated_at"?: string,"whatsapp_templates"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "club_settings_club_id_fkey"
      columns: ["club_id"]
isOneToOne: true
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"clubs": {
                  Row: {
                    "accent_color": string | null,"city": string | null,"created_at": string,"id": string,"is_active": boolean,"legal_name": string | null,"logo_url": string | null,"name": string,"plan": Database["public"]['Enums']["plan_tier"],"primary_color": string | null,"privacy_email": string | null,"slug": string,"tagline": string | null,"timezone": string,"whatsapp_phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accent_color"?: string | null,"city"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"legal_name"?: string | null,"logo_url"?: string | null,"name": string,"plan"?: Database["public"]['Enums']["plan_tier"],"primary_color"?: string | null,"privacy_email"?: string | null,"slug": string,"tagline"?: string | null,"timezone"?: string,"whatsapp_phone"?: string | null
                  }
                  Update: {
                    "accent_color"?: string | null,"city"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"legal_name"?: string | null,"logo_url"?: string | null,"name"?: string,"plan"?: Database["public"]['Enums']["plan_tier"],"primary_color"?: string | null,"privacy_email"?: string | null,"slug"?: string,"tagline"?: string | null,"timezone"?: string,"whatsapp_phone"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"courts": {
                  Row: {
                    "assign_order": number,"club_id": string,"description": string | null,"id": string,"is_active": boolean,"is_covered": boolean,"label": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assign_order"?: number,"club_id": string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"is_covered"?: boolean,"label": string,"venue_id": string
                  }
                  Update: {
                    "assign_order"?: number,"club_id"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"is_covered"?: boolean,"label"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "courts_club_id_venue_id_fkey"
      columns: ["club_id","venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"equipment_items": {
                  Row: {
                    "club_id": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"price_cents": number,"stock": number
                  }
                  ComputedFields: never
                  Insert: {
                    "club_id": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"price_cents": number,"stock": number
                  }
                  Update: {
                    "club_id"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"price_cents"?: number,"stock"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "equipment_items_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"fixed_slots": {
                  Row: {
                    "club_id": string,"code": string,"court_id": string | null,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"decided_reason": string | null,"duration_minutes": number,"ends_on": string | null,"id": string,"note": string | null,"player_name": string,"player_phone": string,"source": string,"starts_at": string,"starts_on": string,"status": string,"venue_id": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "club_id": string,"code"?: string,"court_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decided_reason"?: string | null,"duration_minutes": number,"ends_on"?: string | null,"id"?: string,"note"?: string | null,"player_name": string,"player_phone": string,"source": string,"starts_at": string,"starts_on": string,"status"?: string,"venue_id": string,"weekday": number
                  }
                  Update: {
                    "club_id"?: string,"code"?: string,"court_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"decided_reason"?: string | null,"duration_minutes"?: number,"ends_on"?: string | null,"id"?: string,"note"?: string | null,"player_name"?: string,"player_phone"?: string,"source"?: string,"starts_at"?: string,"starts_on"?: string,"status"?: string,"venue_id"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "fixed_slots_club_id_court_id_fkey"
      columns: ["club_id","court_id"]
isOneToOne: false
      referencedRelation: "courts"
      referencedColumns: ["club_id","id"]
    },{
      foreignKeyName: "fixed_slots_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fixed_slots_club_id_venue_id_fkey"
      columns: ["club_id","venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"opening_hours": {
                  Row: {
                    "closes_at": string,"club_id": string,"id": string,"opens_at": string,"venue_id": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "closes_at": string,"club_id": string,"id"?: string,"opens_at": string,"venue_id": string,"weekday": number
                  }
                  Update: {
                    "closes_at"?: string,"club_id"?: string,"id"?: string,"opens_at"?: string,"venue_id"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "opening_hours_club_id_venue_id_fkey"
      columns: ["club_id","venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_cents": number,"booking_id": string,"club_id": string,"created_at": string,"created_by": string,"id": string,"idempotency_key": string,"kind": Database["public"]['Enums']["payment_kind"],"method": Database["public"]['Enums']["payment_method"],"reason": string | null,"reverses_payment_id": string | null,"seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"booking_id": string,"club_id": string,"created_at"?: string,"created_by": string,"id"?: string,"idempotency_key": string,"kind"?: Database["public"]['Enums']["payment_kind"],"method": Database["public"]['Enums']["payment_method"],"reason"?: string | null,"reverses_payment_id"?: string | null,"seq"?: never
                  }
                  Update: {
                    "amount_cents"?: number,"booking_id"?: string,"club_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"idempotency_key"?: string,"kind"?: Database["public"]['Enums']["payment_kind"],"method"?: Database["public"]['Enums']["payment_method"],"reason"?: string | null,"reverses_payment_id"?: string | null,"seq"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_reverses_payment_id_fkey"
      columns: ["reverses_payment_id"]
isOneToOne: true
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"promotions": {
                  Row: {
                    "amount_off_cents": number | null,"club_id": string,"code": string | null,"created_at": string,"created_by": string | null,"ends_time": string | null,"id": string,"is_active": boolean,"kind": string,"max_uses": number | null,"name": string,"once_per_phone": boolean,"percent_off": number | null,"starts_time": string | null,"valid_from": string | null,"valid_until": string | null,"weekdays": (number)[] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_off_cents"?: number | null,"club_id": string,"code"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_time"?: string | null,"id"?: string,"is_active"?: boolean,"kind": string,"max_uses"?: number | null,"name": string,"once_per_phone"?: boolean,"percent_off"?: number | null,"starts_time"?: string | null,"valid_from"?: string | null,"valid_until"?: string | null,"weekdays"?: (number)[] | null
                  }
                  Update: {
                    "amount_off_cents"?: number | null,"club_id"?: string,"code"?: string | null,"created_at"?: string,"created_by"?: string | null,"ends_time"?: string | null,"id"?: string,"is_active"?: boolean,"kind"?: string,"max_uses"?: number | null,"name"?: string,"once_per_phone"?: boolean,"percent_off"?: number | null,"starts_time"?: string | null,"valid_from"?: string | null,"valid_until"?: string | null,"weekdays"?: (number)[] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "promotions_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"rates": {
                  Row: {
                    "club_id": string,"duration_minutes": number,"ends_at": string,"id": string,"name": string,"price_cents": number,"starts_at": string,"venue_id": string,"weekdays": (number)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "club_id": string,"duration_minutes": number,"ends_at": string,"id"?: string,"name": string,"price_cents": number,"starts_at": string,"venue_id": string,"weekdays": (number)[]
                  }
                  Update: {
                    "club_id"?: string,"duration_minutes"?: number,"ends_at"?: string,"id"?: string,"name"?: string,"price_cents"?: number,"starts_at"?: string,"venue_id"?: string,"weekdays"?: (number)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "rates_club_id_venue_id_fkey"
      columns: ["club_id","venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"tournament_categories": {
                  Row: {
                    "capacity": number,"club_id": string,"id": string,"name": string,"tournament_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"club_id": string,"id"?: string,"name": string,"tournament_id": string
                  }
                  Update: {
                    "capacity"?: number,"club_id"?: string,"id"?: string,"name"?: string,"tournament_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournament_categories_club_id_tournament_id_fkey"
      columns: ["club_id","tournament_id"]
isOneToOne: false
      referencedRelation: "tournaments"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"tournament_entries": {
                  Row: {
                    "category_id": string,"club_id": string,"code": string,"contact_phone": string,"created_at": string,"id": string,"paid": boolean,"player1": string,"player2": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"club_id": string,"code": string,"contact_phone": string,"created_at"?: string,"id"?: string,"paid"?: boolean,"player1": string,"player2": string
                  }
                  Update: {
                    "category_id"?: string,"club_id"?: string,"code"?: string,"contact_phone"?: string,"created_at"?: string,"id"?: string,"paid"?: boolean,"player1"?: string,"player2"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournament_entries_club_id_category_id_fkey"
      columns: ["club_id","category_id"]
isOneToOne: false
      referencedRelation: "tournament_categories"
      referencedColumns: ["club_id","id"]
    }
                  ]
                },"tournament_matches": {
                  Row: {
                    "category_id": string,"club_id": string,"entry1_id": string | null,"entry2_id": string | null,"id": string,"is_bye": boolean,"round": number,"score": string | null,"slot": number,"updated_at": string,"updated_by": string | null,"winner_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"club_id": string,"entry1_id"?: string | null,"entry2_id"?: string | null,"id"?: string,"is_bye"?: boolean,"round": number,"score"?: string | null,"slot": number,"updated_at"?: string,"updated_by"?: string | null,"winner_id"?: string | null
                  }
                  Update: {
                    "category_id"?: string,"club_id"?: string,"entry1_id"?: string | null,"entry2_id"?: string | null,"id"?: string,"is_bye"?: boolean,"round"?: number,"score"?: string | null,"slot"?: number,"updated_at"?: string,"updated_by"?: string | null,"winner_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournament_matches_club_id_category_id_fkey"
      columns: ["club_id","category_id"]
isOneToOne: false
      referencedRelation: "tournament_categories"
      referencedColumns: ["club_id","id"]
    },{
      foreignKeyName: "tournament_matches_entry1_id_fkey"
      columns: ["entry1_id"]
isOneToOne: false
      referencedRelation: "tournament_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tournament_matches_entry2_id_fkey"
      columns: ["entry2_id"]
isOneToOne: false
      referencedRelation: "tournament_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tournament_matches_winner_id_fkey"
      columns: ["winner_id"]
isOneToOne: false
      referencedRelation: "tournament_entries"
      referencedColumns: ["id"]
    }
                  ]
                },"tournaments": {
                  Row: {
                    "club_id": string,"created_at": string,"description": string | null,"entry_cents": number,"id": string,"name": string,"registration_open": boolean,"starts_on": string
                  }
                  ComputedFields: never
                  Insert: {
                    "club_id": string,"created_at"?: string,"description"?: string | null,"entry_cents"?: number,"id"?: string,"name": string,"registration_open"?: boolean,"starts_on": string
                  }
                  Update: {
                    "club_id"?: string,"created_at"?: string,"description"?: string | null,"entry_cents"?: number,"id"?: string,"name"?: string,"registration_open"?: boolean,"starts_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tournaments_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                },"venues": {
                  Row: {
                    "address": string | null,"club_id": string,"id": string,"is_active": boolean,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"club_id": string,"id"?: string,"is_active"?: boolean,"name": string
                  }
                  Update: {
                    "address"?: string | null,"club_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venues_club_id_fkey"
      columns: ["club_id"]
isOneToOne: false
      referencedRelation: "clubs"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "apply_promo_code":
{ Args: { "p_code": string,"p_hold_id": string,"p_hold_token": string }; Returns: {
              "deposit_cents": number,"discount_cents": number,"name": string,"price_cents": number
            }[]
                           },
"available_slots":
{ Args: { "p_date": string,"p_duration_minutes": number,"p_venue_id": string }; Returns: {
              "deposit_cents": number,"free_courts": number,"price_cents": number,"starts_at": string
            }[]
                           },
"block_court":
{ Args: { "p_court_id": string,"p_displace"?: boolean,"p_ends_at": string,"p_reason": string,"p_starts_at": string }; Returns: string
                           },
"cancel_booking":
{ Args: { "p_booking_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_enrollment":
{ Args: { "p_enrollment_id": string }; Returns: undefined
                           },
"class_sessions":
{ Args: { "p_club_id": string,"p_days"?: number }; Returns: {
              "class_id": string,"session_date": string,"spots_left": number,"starts_at": string
            }[]
                           },
"close_cash_day":
{ Args: { "p_club_id": string,"p_date": string,"p_declared": Json,"p_note"?: string,"p_notes"?: Json }; Returns: string
                           },
"club_brackets":
{ Args: { "p_club_id": string }; Returns: {
              "category": string,"category_id": string,"is_bye": boolean,"pair1": string,"pair2": string,"round": number,"score": string,"slot": number,"starts_on": string,"tournament": string,"tournament_id": string,"updated_at": string,"winner": number
            }[]
                           },
"club_has_promo_codes":
{ Args: { "p_club_id": string }; Returns: boolean
                           },
"club_privacy":
{ Args: { "p_slug": string }; Returns: {
              "address": string,"city": string,"legal_name": string,"name": string,"plan": Database["public"]['Enums']["plan_tier"],"privacy_email": string,"whatsapp_phone": string
            }[]
                           },
"court_availability":
{ Args: { "p_date": string,"p_duration_minutes": number,"p_venue_id": string }; Returns: {
              "court_id": string,"is_free": boolean,"price_cents": number,"starts_at": string
            }[]
                           },
"create_fixed_slot":
{ Args: { "p_court_id": string,"p_duration_minutes": number,"p_note"?: string,"p_player_name": string,"p_player_phone": string,"p_starts_at": string,"p_starts_on"?: string,"p_weekday": number }; Returns: {
              "conflicts": (string)[],"fixed_slot_id": string
            }[]
                           },
"create_hold":
{ Args: { "p_channel"?: Database["public"]['Enums']["booking_channel"],"p_court_id"?: string,"p_duration_minutes": number,"p_starts_at": string,"p_venue_id": string }; Returns: {
              "court_id": string,"court_label": string,"expires_at": string,"hold_id": string,"hold_token": string,"price_cents": number
            }[]
                           },
"decide_fixed_slot":
{ Args: { "p_approve": boolean,"p_court_id"?: string,"p_id": string,"p_reason"?: string }; Returns: {
              "conflicts": (string)[],"court_label": string
            }[]
                           },
"enroll_class":
{ Args: { "p_class_id": string,"p_player_name": string,"p_player_phone": string,"p_session_date": string }; Returns: string
                           },
"generate_bracket":
{ Args: { "p_category_id": string,"p_entry_ids"?: (string)[] }; Returns: number
                           },
"get_cash_day":
{ Args: { "p_club_id": string,"p_date": string }; Returns: {
              "balance_cents": number,"closed_expected_cents": number,"declared_cents": number,"deposit_cents": number,"expected_cents": number,"method": Database["public"]['Enums']["payment_method"],"note": string
            }[]
                           },
"get_folio":
{ Args: { "p_public_token": string }; Returns: {
              "bank_clabe": string | null,"bank_holder": string | null,"bank_name": string | null,"cancellation_policy": string,"city": string,"club_name": string,"club_slug": string,"court_label": string,"deposit_cents": number,"deposit_due_at": string,"ends_at": string,"folio": string,"paid_cents": number,"payment_status": Database["public"]['Enums']["payment_status"],"player_first_name": string,"price_cents": number,"primary_color": string,"starts_at": string,"status": Database["public"]['Enums']["booking_status"],"timezone": string,"transfer_instructions": string,"venue_name": string,"whatsapp_phone": string
            }[]
                           },
"player_release_hold":
{ Args: { "p_public_token": string }; Returns: undefined
                           },
"get_folio_equipment":
{ Args: { "p_public_token": string }; Returns: {
              "name": string,"quantity": number,"unit_price_cents": number
            }[]
                           },
"get_public_club":
{ Args: { "p_slug": string }; Returns: {
              "accent_color": string,"allowed_durations_minutes": (number)[],"cancellation_policy": string,"city": string,"club_id": string,"deposit_fixed_cents": number,"deposit_mode": Database["public"]['Enums']["deposit_mode"],"deposit_percent": number,"hold_minutes_web": number,"logo_url": string,"name": string,"plan": Database["public"]['Enums']["plan_tier"],"primary_color": string,"tagline": string,"timezone": string,"venue_id": string,"venue_name": string,"whatsapp_phone": string
            }[]
                           },
"hold_equipment":
{ Args: { "p_hold_id": string,"p_hold_token": string }; Returns: {
              "free": number,"item_id": string,"name": string,"price_cents": number
            }[]
                           },
"log_app_error":
{ Args: { "p_digest": string,"p_fingerprint": string,"p_message": string,"p_path": string,"p_source": string }; Returns: boolean
                           },
"mark_contacted":
{ Args: { "p_booking_id": string }; Returns: undefined
                           },
"player_bookings":
{ Args: { "p_club_id": string,"p_phone": string }; Returns: {
              "booking_id": string,"can_change": boolean,"change_note": string,"court_label": string,"deposit_cents": number,"deposit_due_at": string,"ends_at": string,"extras_cents": number,"folio": string,"paid_cents": number,"payment_status": Database["public"]['Enums']["payment_status"],"player_name": string,"price_cents": number,"starts_at": string,"status": Database["public"]['Enums']["booking_status"]
            }[]
                           },
"player_from_token":
{ Args: { "p_public_token": string }; Returns: {
              "club_id": string,"club_slug": string,"player_phone": string
            }[]
                           },
"player_reschedule":
{ Args: { "p_booking_id": string,"p_club_id": string,"p_new_start": string,"p_phone": string }; Returns: {
              "court_label": string,"folio": string,"paid_cents": number,"price_cents": number,"starts_at": string
            }[]
                           },
"public_promotions":
{ Args: { "p_club_id": string }; Returns: {
              "amount_off_cents": number,"ends_time": string,"name": string,"percent_off": number,"starts_time": string,"valid_until": string,"weekdays": (number)[]
            }[]
                           },
"staff_move_booking":
{ Args: { "p_booking_id": string,"p_court_id": string,"p_new_start": string }; Returns: {
              "court_label": string,"price_cents": number,"starts_at": string
            }[]
                           },
"record_match_result":
{ Args: { "p_match_id": string,"p_score": string,"p_winner_id": string }; Returns: undefined
                           },
"record_payment":
{ Args: { "p_amount_cents": number,"p_booking_id": string,"p_idempotency_key": string,"p_method": Database["public"]['Enums']["payment_method"] }; Returns: string
                           },
"register_pair":
{ Args: { "p_category_id": string,"p_contact_phone": string,"p_player1": string,"p_player2": string }; Returns: string
                           },
"release_hold":
{ Args: { "p_hold_id": string,"p_hold_token"?: string }; Returns: undefined
                           },
"request_fixed_slot":
{ Args: { "p_duration_minutes": number,"p_note"?: string,"p_player_name": string,"p_player_phone": string,"p_starts_at": string,"p_venue_id": string,"p_weekday": number }; Returns: {
              "code": string,"price_cents": number
            }[]
                           },
"restore_booking":
{ Args: { "p_booking_id": string }; Returns: Database["public"]['Enums']["booking_status"]
                           },
"retry_hold":
{ Args: { "p_hold_id": string,"p_hold_token": string }; Returns: string
                           },
"reverse_payment":
{ Args: { "p_payment_id": string,"p_reason"?: string }; Returns: string
                           },
"save_promotion":
{ Args: { "p_amount_off_cents": number,"p_club_id": string,"p_code": string,"p_ends_time": string,"p_id": string,"p_kind": string,"p_max_uses": number,"p_name": string,"p_once_per_phone": boolean,"p_percent_off": number,"p_starts_time": string,"p_valid_from": string,"p_valid_until": string,"p_weekdays": (number)[] }; Returns: string
                           },
"staff_add_pair":
{ Args: { "p_category_id": string,"p_contact_phone": string,"p_player1": string,"p_player2": string }; Returns: string
                           },
"staff_remove_pair":
{ Args: { "p_entry_id": string }; Returns: undefined
                           },
"set_entry_paid":
{ Args: { "p_entry_id": string,"p_paid": boolean }; Returns: undefined
                           },
"set_fixed_slot_status":
{ Args: { "p_id": string,"p_status": string }; Returns: (string)[]
                           },
"set_promotion_active":
{ Args: { "p_active": boolean,"p_id": string }; Returns: undefined
                           },
"submit_hold":
{ Args: { "p_hold_id": string,"p_hold_token": string,"p_player_name": string,"p_player_phone": string }; Returns: {
              "folio": string,"public_token": string
            }[]
                           },
"submit_hold_with_equipment":
{ Args: { "p_hold_id": string,"p_hold_token": string,"p_items": Json,"p_player_name": string,"p_player_phone": string }; Returns: {
              "folio": string,"public_token": string
            }[]
                           },
"sweep_club":
{ Args: { "p_club_id": string }; Returns: undefined
                           },
"take_rate":
{ Args: { "p_key": string,"p_max": number,"p_window_seconds": number }; Returns: boolean
                           },
"delete_tournament":
{ Args: { "p_tournament_id": string }; Returns: undefined
                           },
"tournament_board":
{ Args: { "p_club_id": string }; Returns: {
              "capacity": number,"category": string,"category_id": string,"taken": number,"tournament_id": string
            }[]
                           },
"unblock_court":
{ Args: { "p_block_id": string }; Returns: undefined
                           },
"verify_player":
{ Args: { "p_club_id": string,"p_folio": string,"p_phone": string }; Returns: boolean
                           }
          }
          Enums: {
            "booking_channel": "web"|"reception","booking_status": "hold"|"reserved"|"confirmed"|"displaced"|"in_review"|"expired"|"cancelled"|"completed"|"no_show"|"blocked"|"released","deposit_mode": "fixed"|"percent"|"none","member_role": "owner"|"reception","payment_kind": "payment"|"undo"|"correction","payment_method": "transfer"|"cash"|"card","payment_status": "not_required"|"pending"|"deposit_received"|"paid"|"to_review"|"refunded_partial"|"refunded"|"credit","plan_tier": "directa"|"club"|"arena"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "booking_channel": ["web", "reception"],"booking_status": ["hold", "reserved", "confirmed", "displaced", "in_review", "expired", "cancelled", "completed", "no_show", "blocked", "released"],"deposit_mode": ["fixed", "percent", "none"],"member_role": ["owner", "reception"],"payment_kind": ["payment", "undo", "correction"],"payment_method": ["transfer", "cash", "card"],"payment_status": ["not_required", "pending", "deposit_received", "paid", "to_review", "refunded_partial", "refunded", "credit"],"plan_tier": ["directa", "club", "arena"]
          }
        }
} as const
