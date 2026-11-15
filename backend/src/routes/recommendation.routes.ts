import { Router } from 'express';
import { recommendationController as c } from '../controllers/recommendation.controller.js';
import { authenticate } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import * as v from '../validators/recommendation.validators.js';

export const recommendationRouter = Router();
recommendationRouter.use(authenticate);
recommendationRouter.get('/', validate({ query: v.recQuery }), c.list);
recommendationRouter.get('/daily-mix', validate({ query: v.recQuery }), c.dailyMix);
recommendationRouter.post('/feedback', validate({ body: v.feedbackBody }), c.feedback);
