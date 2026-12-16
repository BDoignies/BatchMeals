import { endpoint } from '#lib/server/http';
import { storeChecked } from '#lib/server/shopping';

export const POST = endpoint(() => ({ stored: storeChecked() }));
