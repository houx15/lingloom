import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Json = string | number | boolean | null | {
  [key: string]: Json | undefined;
} | Json[];

type GatewayTable<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type GatewayDatabase = {
  public: {
    Tables: {
      events: GatewayTable<
        { id: number; user_id: string; name: string; props: Json; at: string },
        { id?: number; user_id: string; name: string; props: Json; at?: string },
        { id?: number; user_id?: string; name?: string; props?: Json; at?: string }
      >;
      texts: GatewayTable<
        {
          id: string;
          user_id: string;
          language: string;
          theme_no: number;
          topic: string;
          genre: string;
          series_id: string | null;
          stage: number;
          content: Json | null;
          sample_text_id: string | null;
          check_report: Json | null;
          fallback_flag: boolean;
          new_word_count: number;
          saved_at: string | null;
          created_at: string;
        },
        {
          id?: string;
          user_id: string;
          language: string;
          theme_no: number;
          topic: string;
          genre?: string;
          series_id?: string | null;
          stage?: number;
          content?: Json | null;
          sample_text_id?: string | null;
          check_report?: Json | null;
          fallback_flag?: boolean;
          new_word_count?: number;
          saved_at?: string | null;
          created_at?: string;
        },
        {
          id?: string;
          user_id?: string;
          language?: string;
          theme_no?: number;
          topic?: string;
          genre?: string;
          series_id?: string | null;
          stage?: number;
          content?: Json | null;
          sample_text_id?: string | null;
          check_report?: Json | null;
          fallback_flag?: boolean;
          new_word_count?: number;
          saved_at?: string | null;
          created_at?: string;
        }
      >;
      text_sentences: GatewayTable<
        {
          id: string;
          text_id: string;
          idx: number;
          original: string;
          translation: Json;
          tokens: Json;
          annotations: Json | null;
          audio_path: string | null;
        },
        {
          id?: string;
          text_id: string;
          idx: number;
          original: string;
          translation: Json;
          tokens: Json;
          annotations?: Json | null;
          audio_path?: string | null;
        },
        {
          id?: string;
          text_id?: string;
          idx?: number;
          original?: string;
          translation?: Json;
          tokens?: Json;
          annotations?: Json | null;
          audio_path?: string | null;
        }
      >;
      text_new_word_snapshot: GatewayTable<
        { text_id: string; word_id: string },
        { text_id: string; word_id: string },
        { text_id?: string; word_id?: string }
      >;
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

const PAGE_ORIGIN = Deno.env.get("PAGES_ORIGIN") ?? "https://houx15.github.io";

export type AuthenticatedUser = { id: string; accessToken: string };

export function isAllowedOrigin(origin: string): boolean {
  if (origin === PAGE_ORIGIN) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") &&
      ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

export function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers":
      "authorization, apikey, x-client-info, content-type",
    "access-control-max-age": "86400",
    "content-type": "application/json; charset=utf-8",
    "vary": "Origin",
  });
  if (origin && isAllowedOrigin(origin)) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

export function jsonResponse(body: unknown, status: number, headers: Headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

export async function authenticateUser(
  supabaseUrl: string,
  anonKey: string,
  authorization: string,
): Promise<AuthenticatedUser | null> {
  const accessToken = authorization.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!accessToken) return null;
  const anon = createClient<GatewayDatabase>(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await anon.auth.getUser(accessToken);
  if (error || !data.user) return null;
  return { id: data.user.id, accessToken };
}

export async function reserveEvent(
  service: SupabaseClient<GatewayDatabase>,
  userId: string,
  name: string,
  props: Json,
): Promise<number | null> {
  const { data, error } = await service.from("events").insert({
    user_id: userId,
    name,
    props,
  }).select("id").single();
  if (error || !data) return null;
  return data.id;
}

export async function updateEvent(
  service: SupabaseClient<GatewayDatabase>,
  id: number,
  name: string,
  props: Json,
): Promise<void> {
  const { error } = await service.from("events").update({ name, props }).eq(
    "id",
    id,
  );
  if (error) throw new Error("event_update_failed");
}

export async function rejectEvent(
  service: SupabaseClient<GatewayDatabase>,
  id: number,
  name: string,
  props: Json,
): Promise<void> {
  try {
    await updateEvent(service, id, name, props);
  } catch {
    const { error } = await service.from("events").delete().eq("id", id);
    if (error) throw new Error("event_reject_failed");
  }
}
