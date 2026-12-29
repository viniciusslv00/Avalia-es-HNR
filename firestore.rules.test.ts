// Cenários de segurança Zero-Trust validados pelas regras deny-all em firestore.rules.
// Todas as operações abaixo realizadas diretamente pelo navegador/SDK cliente retornam PERMISSION_DENIED.
export interface SecurityCheckCase {
  id: number;
  operation: string;
  path: string;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CHECKS: SecurityCheckCase[] = [
  { id: 1, operation: 'GET', path: '/candidates/cand-1', expected: 'PERMISSION_DENIED' },
  { id: 2, operation: 'LIST', path: '/candidates', expected: 'PERMISSION_DENIED' },
  { id: 3, operation: 'SET', path: '/candidates/cand-1', expected: 'PERMISSION_DENIED' },
  { id: 4, operation: 'GET', path: '/questions/1', expected: 'PERMISSION_DENIED' },
  { id: 5, operation: 'LIST', path: '/questions', expected: 'PERMISSION_DENIED' },
  { id: 6, operation: 'SET', path: '/attempts/att-1', expected: 'PERMISSION_DENIED' },
  { id: 7, operation: 'UPDATE', path: '/attempts/att-1', expected: 'PERMISSION_DENIED' },
  { id: 8, operation: 'GET', path: '/survey_responses/resp-1', expected: 'PERMISSION_DENIED' },
  { id: 9, operation: 'SET', path: '/survey_responses/resp-1', expected: 'PERMISSION_DENIED' },
  { id: 10, operation: 'SET', path: '/survey_receipts/rec-1', expected: 'PERMISSION_DENIED' },
  { id: 11, operation: 'GET', path: '/system_config/auth', expected: 'PERMISSION_DENIED' },
  { id: 12, operation: 'SET', path: '/shadow_admins/attacker', expected: 'PERMISSION_DENIED' },
];
