import { Router } from 'express';
import { searchController as c } from '../controllers/search.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/search.validators.js';

export const searchRouter = Router();
searchRouter.use(authenticate);
searchRouter.get('/', validate({ query: v.searchQuery }), c.search);
searchRouter.get('/suggestions', validate({ query: v.suggestQuery }), c.suggestions);
searchRouter.get('/trending', c.trending);
searchRouter.get('/recent', c.recent);
searchRouter.delete('/recent', c.clearRecent);
