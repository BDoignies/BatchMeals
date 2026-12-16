import { endpoint } from '#lib/server/http';
import { createBatch, mergeDuplicateBatches } from '#lib/server/plan';

export const POST = endpoint(async ({ request }) => {
	const created = createBatch(await request.json());
	// same dish already planned and it keeps long enough: cook it once
	const id = mergeDuplicateBatches([created]).get(created) ?? created;
	return { id, merged: id !== created };
});
