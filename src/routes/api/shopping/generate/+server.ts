import { endpoint } from '#lib/server/http';
import { generateShopping } from '#lib/server/shopping';

export const POST = endpoint(() => generateShopping());
