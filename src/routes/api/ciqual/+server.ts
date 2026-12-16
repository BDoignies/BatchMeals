import { endpoint } from '#lib/server/http';
import { searchCiqual } from '#lib/server/foods';

export const GET = endpoint(({ url }) => searchCiqual(url.searchParams.get('q') ?? '', 20));
