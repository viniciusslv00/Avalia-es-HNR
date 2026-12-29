# Especificação de Segurança — Firestore Zero-Trust

## 1. Invariantes de Dados
1. Nenhum usuário ou navegador pode ler ou gravar diretamente em qualquer coleção do Firestore (`candidates`, `questions`, `attempts`, `survey_responses`, `survey_receipts`, `system_config`).
2. Gabaritos (`correct`), hashes/salts de senha (`passwordHash`, `passwordSalt`) e dados cadastrais completos (CPF sem máscara) permanecem estritamente na camada de servidor.
3. Respostas da pesquisa de satisfação (`survey_responses`) nunca carregam identificadores pessoais (`candidateId`, `fullName`, `cpf`, `attemptId`).
4. O controle de tentativas únicas e o bloqueio temporário por 5 falhas consecutivas de login são executados exclusivamente no servidor.
5. A senha administrativa é lida de variável de ambiente (`ADMIN_PASSWORD`) e nunca escrita no código-fonte.

## 2. Payloads de Teste (Dirty Dozen)
1. Leitura direta não autenticada em `/candidates/{id}` → **NEGADO**
2. Listagem direta de `/candidates` para raspagem de CPFs → **NEGADO**
3. Escrita direta em `/candidates/{id}` com `allowedAttempts: 999` → **NEGADO**
4. Leitura direta de `/questions/{id}` para extrair campo `correct` → **NEGADO**
5. Listagem direta de `/questions` para copiar todo o banco/gabarito → **NEGADO**
6. Criação direta de `/attempts/{id}` com `score: 100, passed: true` → **NEGADO**
7. Atualização direta em `/attempts/{id}` alterando `status` ou `score` → **NEGADO**
8. Leitura direta de `/survey_responses/{id}` antes de 5 respostas → **NEGADO**
9. Inserção direta em `/survey_responses/{id}` com notas fora de 1–5 → **NEGADO**
10. Escrita direta em `/survey_receipts/{id}` para forjar submissão → **NEGADO**
11. Leitura direta de `/system_config/auth` para extrair hash de admin → **NEGADO**
12. Escrita direta em coleção não listada (`/shadow_admins/{id}`) → **NEGADO**
