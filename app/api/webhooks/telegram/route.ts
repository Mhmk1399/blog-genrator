import { NextRequest, NextResponse } from "next/server";
import { validTelegramSecret, processTelegramUpdate } from "@/lib/telegram-actions";
export async function POST(req: NextRequest) {
  if (process.env.TELEGRAM_MODE !== "webhook" || process.env.ENABLE_TELEGRAM_DELIVERY !== "true" || !validTelegramSecret(req.headers.get("x-telegram-bot-api-secret-token"))) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  try {return NextResponse.json(await processTelegramUpdate(await req.json()));}
  catch {return NextResponse.json({error: "Telegram update could not be processed"}, {status: 503});}
}
