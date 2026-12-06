import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const webhookSecret = Deno.env.get("WEBHOOK_SECRET") ?? "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const providedSecret = req.headers.get("x-webhook-secret") ?? "";
    const isAuthorized =
      (webhookSecret && providedSecret === webhookSecret) ||
      (serviceRoleKey && authHeader === `Bearer ${serviceRoleKey}`);

    if (!isAuthorized) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const payload = await req.json();
    const record = payload?.record ?? payload;
    const conversationId: string | undefined = record?.conversation_id;
    const senderId: string | undefined = record?.sender_id;

    if (!conversationId || !senderId) {
      return new Response(JSON.stringify({ skipped: "Missing conversation_id or sender_id" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);

    const { data: conv } = await admin
      .from("conversations")
      .select("user1_id, user2_id")
      .eq("id", conversationId)
      .maybeSingle();

    if (!conv) {
      return new Response(JSON.stringify({ skipped: "Conversation not found" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const recipientId = conv.user1_id === senderId ? conv.user2_id : conv.user1_id;
    if (!recipientId || recipientId === senderId) {
      return new Response(JSON.stringify({ skipped: "No external recipient" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const [{ data: senderProfile }, { data: tokens }] = await Promise.all([
      admin
        .from("profiles")
        .select("display_name, username")
        .eq("id", senderId)
        .maybeSingle(),
      admin
        .from("push_tokens")
        .select("token")
        .eq("user_id", recipientId),
    ]);

    const tokenList = (tokens ?? [])
      .map((t: { token?: string }) => t.token)
      .filter((t): t is string => typeof t === "string" && t.startsWith("ExponentPushToken"));

    if (tokenList.length === 0) {
      return new Response(JSON.stringify({ skipped: "No push tokens for recipient" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const senderName =
      senderProfile?.display_name ||
      (senderProfile?.username ? `@${senderProfile.username}` : "New Message");

    const attachmentType = record?.attachment_type;
    const folderTitle = record?.attachment_payload?.folderTitle;
    const rawContent = typeof record?.content === "string" ? record.content.trim() : "";
    const body =
      attachmentType === "shared_folder"
        ? `Sent you a folder: ${folderTitle || "Shared Folder"}`
        : rawContent
        ? rawContent.slice(0, 180)
        : "Sent you a message";

    const messages = tokenList.map((to) => ({
      to,
      sound: "default",
      priority: "high",
      channelId: "messages",
      title: senderName,
      body,
      data: {
        type: "message",
        conversationId,
        senderId,
      },
    }));

    const pushRes = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(messages),
    });

    const pushJson = await pushRes.json().catch(() => ({}));
    return new Response(JSON.stringify({ sent: tokenList.length, result: pushJson }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Unknown error" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
