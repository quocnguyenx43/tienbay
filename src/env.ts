export const VERSION = '0.1.0';

export interface Env {
  DB: D1Database;
  IMAGES: KVNamespace;
  AI: Ai;
  INGEST_KEY: string;
  MCP_KEY: string;
  SHEETS_WEBHOOK_URL?: string;
  SHEETS_SECRET?: string;
  NOTION_TOKEN?: string;
  NOTION_PAGE_ID?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TIMEZONE?: string;
  REPORT_HOUR?: string;
  PARSE_MODEL?: string;
  CATEGORIES?: string;
  IMAGE_RETENTION_DAYS?: string;
}

export interface Config {
  timezone: string;
  reportHour: number;
  parseModel: string;
  categories: string[];
  imageRetentionDays: number;
}

const DEFAULT_CATEGORIES = 'Food,Transport,Shopping,Bills,Health,Entertainment,Transfer,Income,Other';

export function getConfig(env: Env): Config {
  const reportHour = Number(env.REPORT_HOUR?.trim() || 21);
  const retentionDays = Number(env.IMAGE_RETENTION_DAYS?.trim() || 90);
  const categories = splitList(env.CATEGORIES ?? '');
  return {
    timezone: env.TIMEZONE?.trim() || 'Asia/Ho_Chi_Minh',
    reportHour: Number.isInteger(reportHour) && reportHour >= 0 && reportHour <= 23 ? reportHour : 21,
    parseModel: env.PARSE_MODEL?.trim() || '@cf/google/gemma-4-26b-a4b-it',
    categories: categories.length > 0 ? categories : splitList(DEFAULT_CATEGORIES),
    imageRetentionDays: Number.isInteger(retentionDays) && retentionDays > 0 ? retentionDays : 90,
  };
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
