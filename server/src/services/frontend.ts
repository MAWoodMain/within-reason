import { createHttpApp, registerHttpFallbacks } from '../app/http.js';

const web = createHttpApp(false, undefined, (_req, _res, next) => next());
registerHttpFallbacks(web);
web.listen(Number(process.env.PORT), '127.0.0.1');
