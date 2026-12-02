# 📅 Calendário do Semestre

Envie o **plano de aula em PDF** (ou uma foto dele) e as datas de aulas, provas, trabalhos e exames entram automaticamente no seu calendário. Feito para **alunos**: várias disciplinas, lembretes por e-mail, exportação para Google Calendar e instalação como app.

Stack **MERN**: MongoDB · Express · React (Vite) · Node.js.

---

## Sumário

- [📅 Calendário do Semestre](#-calendário-do-semestre)
  - [Sumário](#sumário)
  - [Funcionalidades](#funcionalidades)
  - [Como funciona a leitura do plano](#como-funciona-a-leitura-do-plano)
  - [Começando](#começando)
    - [Com Docker (recomendado)](#com-docker-recomendado)
    - [Sem Docker](#sem-docker)
    - [E-mail (recuperação de senha e lembretes)](#e-mail-recuperação-de-senha-e-lembretes)
  - [Variáveis de ambiente](#variáveis-de-ambiente)
  - [Estrutura do projeto](#estrutura-do-projeto)
  - [API](#api)
  - [Testes e CI](#testes-e-ci)
  - [Segurança e privacidade](#segurança-e-privacidade)
  - [Limitações conhecidas](#limitações-conhecidas)
  - [Roadmap](#roadmap)
  - [Licença](#licença)

---

## Funcionalidades

**Importação**
- Leitura de **PDF com texto** e de **PDF escaneado ou foto** (PNG, JPG, WebP) via **OCR** (Tesseract).
- **Vários arquivos de uma vez** (até 10): cada um vira uma aba na pré-visualização, e "Salvar tudo" grava todos.
- **Pré-visualização editável** antes de salvar: corrija título, data ou tipo de qualquer evento.
- **Avisos automáticos**: datas em feriado nacional fixo ou fim de semana, aulas faltando na sequência e notas que não somam 10.
- Ao reenviar um plano já salvo, o app mostra quantas datas são novas e quantas foram removidas, e pede confirmação.
- Fallback opcional com **IA** (API da Anthropic) quando o parser não reconhece o formato.

**Calendário**
- Várias disciplinas, cada uma com cor própria; mostrar, ocultar ou excluir.
- Visões de **mês**, **semana** e **lista**, filtros por disciplina e por tipo (aula, prova, trabalho, exame, evento).
- Criar, editar e excluir eventos manualmente, com horário, local ou link e observações.
- Painel com os **próximos 7 dias** e quantas aulas e avaliações faltam.
- **Calculadora de notas**: lança as notas e mostra a média necessária nos itens pendentes.

**Conta e compartilhamento**
- Cadastro, login e **recuperação de senha** por e-mail.
- **Compartilhar por link** (somente leitura): quem abre pode assinar o `.ics` ou adicionar a disciplina ao próprio calendário. Observações e notas nunca são compartilhadas.
- **Exportação `.ics`** (Google Calendar, Outlook, Apple), com lembrete de 1 dia antes em provas, trabalhos e exame.

**Lembretes e app**
- **Lembretes por e-mail** (opcionais): provas, trabalhos e exame, em um e-mail por dia, com antecedência e horário à sua escolha.
- **PWA**: instalável no celular e no computador; abre offline em modo leitura.
- Modo escuro automático e layout responsivo.

---

## Como funciona a leitura do plano

```
PDF / imagem ──► tem texto? ──sim──► parser
                     │
                     └─não──► OCR (poppler + tesseract) ──► correção de erros de OCR ──► parser
                                                                                          │
                          fallback com IA (opcional, se nada foi encontrado) ◄────────────┤
                                                                                          ▼
                                                  eventos + composição das notas + avisos ──► pré-visualização ──► MongoDB
```

O parser (`server/parser.js`) identifica cada linha da tabela (`dd/mm`, número da aula, tipo e descrição), classifica o evento e extrai a composição das notas. Em PDFs escaneados, o OCR roda com dois modos de segmentação e o app fica com o resultado que encontrar mais eventos. **Sempre confira a pré-visualização**, principalmente em arquivos lidos por OCR.

---

## Começando

### Com Docker (recomendado)

```bash
git clone <url-do-repositorio>
cd calendario-mern

# crie um .env na raiz com, no mínimo:
echo "JWT_SECRET=$(openssl rand -hex 32)" > .env

docker compose up --build
```

Acesse **http://localhost:8080**. A imagem do servidor já inclui `tesseract-ocr` (com português) e `poppler-utils`.

### Sem Docker

Requisitos: **Node 20+**, **MongoDB** e, para OCR, `tesseract-ocr`, `tesseract-ocr-por` e `poppler-utils`.

```bash
# Ubuntu/Debian (OCR)
sudo apt install tesseract-ocr tesseract-ocr-por poppler-utils

# API
cd server
cp .env.example .env
npm install
npm run dev          # http://localhost:5000

# Frontend (outro terminal)
cd client
npm install
npm run dev          # http://localhost:5173
```

O Vite encaminha `/api` para a porta 5000 durante o desenvolvimento.

### E-mail (recuperação de senha e lembretes)

Defina `SMTP_URL`, `MAIL_FROM` e `APP_URL`. Sem `SMTP_URL`, as mensagens aparecem apenas no **log do servidor**, o que basta para testar.

---

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `MONGO_URI` | não | Conexão com o MongoDB. Padrão: `mongodb://127.0.0.1:27017/calendario` |
| `PORT` | não | Porta da API. Padrão: `5000` |
| `JWT_SECRET` | **em produção** | Segredo dos tokens de login. Use uma string longa e aleatória |
| `APP_URL` | para e-mails | Endereço público do app, usado nos links dos e-mails |
| `SMTP_URL` | para e-mails | Ex.: `smtp://usuario:senha@smtp.exemplo.com:587` |
| `MAIL_FROM` | não | Remetente dos e-mails |
| `TZ` | não | Fuso do horário dos lembretes. Ex.: `America/Sao_Paulo` |
| `OCR_LANG` | não | Idioma do OCR. Padrão: `por` |
| `ANTHROPIC_API_KEY` | não | Ativa o fallback com IA quando o parser não acha datas |

---

## Estrutura do projeto

```
calendario-mern/
├── docker-compose.yml
├── .github/workflows/ci.yml
├── server/
│   ├── index.js          # API Express, modelos e rotas
│   ├── parser.js         # leitura do plano, classificação e avisos
│   ├── ocr.js            # poppler + tesseract e correção de erros de OCR
│   ├── ai.js             # fallback opcional com IA
│   ├── auth.js           # JWT e hash de senha
│   ├── mail.js           # envio de e-mail (SMTP)
│   ├── reminders.js      # montagem e regras dos lembretes
│   ├── ics.js            # exportação .ics
│   └── *.test.js         # testes (node:test)
└── client/
    ├── src/App.jsx       # interface (React + FullCalendar)
    ├── public/           # manifest, ícones e service worker (PWA)
    └── nginx.conf        # usado na imagem Docker
```

---

## API

Rotas sob `/api`. Todas exigem `Authorization: Bearer <token>`, exceto as marcadas como públicas.

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/auth/register` · `/auth/login` | Cadastro e login (públicas) |
| `POST` | `/auth/forgot` · `/auth/reset` | Recuperação de senha (públicas) |
| `GET` | `/public/:token` · `/public/:token/ics` | Calendário compartilhado e `.ics` (públicas) |
| `POST` | `/public/:token/copy` | Adiciona um calendário compartilhado à sua conta |
| `POST` | `/import` | Envia até 10 arquivos (`multipart`, campo `files`) e devolve as pré-visualizações |
| `POST` | `/events/bulk` | Salva uma disciplina e seus eventos |
| `GET` `POST` | `/events` | Lista e cria eventos |
| `PUT` `DELETE` | `/events/:id` | Edita e exclui um evento |
| `GET` | `/courses` | Lista suas disciplinas |
| `PUT` `DELETE` | `/courses/:id` | Edita (cor, notas) e exclui uma disciplina |
| `POST` | `/courses/:id/share` | Cria, renova ou desativa o link de compartilhamento |
| `GET` | `/export.ics?courses=id1,id2` | Exporta para calendário |
| `GET` `PUT` | `/me/reminders` | Lê e altera os lembretes |
| `POST` | `/me/reminders/test` | Envia um e-mail de teste |

---

## Testes e CI

```bash
cd server && npm test
```

Cobrem o parser (incluindo texto vindo de OCR), as regras de feriado e de itens faltantes, o login (token e hash de senha) e os lembretes. O workflow do GitHub Actions roda os testes do servidor e o build do frontend a cada push.

---

## Segurança e privacidade

- Senhas com **bcrypt**; sessões com **JWT** de 7 dias; cada aluno só acessa as próprias disciplinas e eventos.
- A API valida e filtra todos os campos recebidos, usa `helmet` e limita requisições (com limite mais rígido em login e recuperação de senha).
- Links de redefinição de senha valem **1 hora**, funcionam uma vez e ficam guardados apenas como hash.
- Links de compartilhamento são secretos e podem ser renovados ou desativados a qualquer momento. Quem tem o link acessa o calendário.
- Os dados guardados para uso offline são apagados ao entrar e ao sair da conta.

---

## Limitações conhecidas

- **OCR não é perfeito.** Em testes com um plano escaneado, o OCR leu 32 de 33 datas, com números de aula e alguns títulos errados. Revise a pré-visualização.
- Depois de redefinir a senha, sessões já abertas continuam válidas até expirarem.
- Feriados verificados: apenas nacionais de data fixa (não inclui feriados móveis nem o calendário da instituição).
- O modo offline é **somente leitura**.
- Se dois arquivos do mesmo lote forem da mesma disciplina e semestre, o segundo substitui o primeiro.

---

## Roadmap

- [ ] Encerrar sessões ao trocar a senha
- [ ] Descadastro de lembretes com um clique pelo e-mail
- [ ] Feriados móveis e calendário acadêmico da instituição
- [ ] Notificações push
- [ ] Sincronização direta com o Google Calendar
- [ ] Migração do servidor para TypeScript

---

## Licença

Defina a licença do projeto (por exemplo, MIT) e adicione o arquivo `LICENSE`.