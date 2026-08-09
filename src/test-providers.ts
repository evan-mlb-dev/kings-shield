import { BUILDS_DATABASE } from './app/services/builds-api';

/** Tests never reach the real database */
export default [{ provide: BUILDS_DATABASE, useValue: { auth: '', data: '' } }];
