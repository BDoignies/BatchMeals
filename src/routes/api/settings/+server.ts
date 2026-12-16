import { endpoint } from '#lib/server/http';
import { getSettings, saveSettings } from '#lib/server/settings';

export const GET = endpoint(() => getSettings());
export const PUT = endpoint(async ({ request }) => saveSettings(await request.json()));
