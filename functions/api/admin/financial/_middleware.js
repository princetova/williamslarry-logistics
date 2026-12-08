import {json} from '../../../_lib/http.js';
import {financialOperationsEnabled} from '../../../_lib/finance.js';

export async function onRequest(context) {
  const method = context.request.method.toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !financialOperationsEnabled(context.env)) {
    return json(503, {ok:false, message:'Financial operations are disabled pending authenticated business acceptance.'});
  }
  return context.next();
}
