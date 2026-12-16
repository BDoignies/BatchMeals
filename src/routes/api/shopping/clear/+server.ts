import { endpoint } from '#lib/server/http';
import { clearShopping } from '#lib/server/shopping';

export const POST = endpoint(async ({ request }) => clearShopping(!!(await request.json()).onlyChecked));
