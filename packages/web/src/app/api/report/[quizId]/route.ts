import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

export async function GET(request: Request, { params }: { params: Promise<{ quizId: string }> }) {
  try {
    // The report contains every player's answers. Keep the endpoint behind
    // the same manager password used by the Rahoot admin area.
    const managerPassword = request.headers.get("x-manager-password") || ""
    const configRoot = process.env.CONFIG_PATH || path.join(process.cwd(), "../../config")
    const gameConfigPath = path.join(configRoot, "game.json")
    let configuredPassword = ""

    try {
      configuredPassword = JSON.parse(fs.readFileSync(gameConfigPath, "utf-8")).managerPassword || ""
    } catch {
      return NextResponse.json({ error: "Manager authentication is unavailable" }, { status: 503 })
    }

    if (!managerPassword || !configuredPassword || managerPassword !== configuredPassword) {
      return NextResponse.json({ error: "Manager authentication required" }, { status: 401 })
    }

    const resolvedParams = await params
    const quizId = resolvedParams.quizId.endsWith('.json') ? resolvedParams.quizId : resolvedParams.quizId + '.json';
    
    // O Next.js roda dentro do container na pasta /app/packages/web
    // Então voltamos duas pastas para achar o config/quizz
    const filePath = path.join(process.cwd(), '../../config/quizz', quizId);
    
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: `Quiz file not found inside container at: ${filePath}` }, { status: 404 });
    }
    
    const rawData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

    // Apply player name corrections
    const namesPath = path.join(process.cwd(), '../../config/player-names.json');
    let nameCorrections: Record<string, string> = {};
    try {
      if (fs.existsSync(namesPath)) {
        nameCorrections = JSON.parse(fs.readFileSync(namesPath, 'utf-8'));
      }
    } catch {}

    if (rawData.lastSessionStats && Object.keys(nameCorrections).length > 0) {
      rawData.lastSessionStats = rawData.lastSessionStats.map((player: any) => {
        const key = player.clientId || player.realName || player.username || '';
        if (key && nameCorrections[key]) {
          return { ...player, displayName: nameCorrections[key] };
        }
        return player;
      });
    }

    // ── Turmas anteriores ────────────────────────────────────────────────
    //
    // `lastSessionStats` guarda UMA sessao: a proxima turma sobrescreve a
    // anterior no arquivo do quiz. Foi o que a Malasia relatou — reaproveitar o
    // quiz para um novo grupo apagava o resultado do grupo passado.
    //
    // Os dados nunca se perderam: cada sessao continua inteira no banco, em
    // `sessions` + `session_players`. O que faltava era o relatorio saber
    // procurar la. Entao esta rota devolve a LISTA de sessoes, e quando o
    // pedido nomeia uma delas ela e reconstruida no MESMO formato de
    // `lastSessionStats` — assim as 742 linhas da pagina do relatorio seguem
    // funcionando sem alteracao, para qualquer turma.
    const url = new URL(request.url);
    const sessaoPedida = url.searchParams.get('session');
    const idSemJson = quizId.replace(/\.json$/, '');

    try {
      const dbPath = path.join(process.cwd(), '../../config/rahoot.db');
      if (fs.existsSync(dbPath)) {
        // Somente leitura: este processo nunca escreve no banco do jogo.
        const db = new DatabaseSync(dbPath, { readOnly: true });
        const hasDisplayNames = Boolean(db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
        ).get('account_display_names'));
        const hasAbbrevDisplayNames = Boolean(db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
        ).get('abbrev_display_names'));
        // The full name is skipped when another account shares the abbreviated name:
        // such a row can hold two people's classic games.
        const displayNameSql = `COALESCE(${hasDisplayNames ? 'n.full_name' : 'NULL'}, ${hasAbbrevDisplayNames ? 'ab.full_name' : 'NULL'}, p.real_name)`;
        const displayNameJoin = [
          hasDisplayNames
            ? 'LEFT JOIN account_display_names n ON n.account = LOWER(p.account) AND NOT EXISTS (SELECT 1 FROM ldap_identities i2 WHERE LOWER(i2.display_name) = LOWER(p.real_name) AND LOWER(i2.account) <> LOWER(p.account))'
            : '',
          hasAbbrevDisplayNames
            ? 'LEFT JOIN abbrev_display_names ab ON ab.abbrev = LOWER(p.real_name) AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(p.real_name))'
            : '',
        ].filter(Boolean).join('\n             ');

        rawData.sessions = db.prepare(
          `SELECT s.id, s.started_at AS startedAt, s.ended_at AS endedAt,
                  COUNT(sp.id) AS players
             FROM sessions s
             LEFT JOIN session_players sp ON sp.session_id = s.id
            WHERE s.mode = 'classic' AND (s.quiz_id = ? OR s.quiz_id = ?)
            GROUP BY s.id
            ORDER BY s.started_at DESC`
        ).all(quizId, idSemJson);

        // ── Solo, como mais uma "turma" ──────────────────────────────────
        //
        // Uma tentativa solo ja e uma sessao (`mode='solo'`) com as respostas
        // por pergunta em `session_players.answers_json` — o mesmo material das
        // sessoes ao vivo. Faltava so o relatorio oferece-las.
        //
        // Entram como UMA opcao agregada, nao uma por tentativa: um quiz com
        // cinquenta pessoas praticando encheria o seletor e ninguem acharia as
        // turmas ao vivo no meio.
        const resumoSolo = db.prepare(
          `SELECT COUNT(*) AS attempts, COUNT(DISTINCT sp.player_id) AS people,
                  MIN(s.started_at) AS first, MAX(s.started_at) AS last
             FROM sessions s
             JOIN session_players sp ON sp.session_id = s.id
            WHERE s.mode = 'solo' AND (s.quiz_id = ? OR s.quiz_id = ?)`
        ).get(quizId, idSemJson) as any;

        if (resumoSolo && Number(resumoSolo.attempts) > 0) {
          // Duas visoes do solo, nesta ordem — a media entra PRIMEIRO e por
          // isso vira o padrao quando o quiz so foi jogado em solo:
          //   solo:avg  -> uma linha por PESSOA = media das tentativas dela
          //   solo:all  -> uma linha por TENTATIVA (evolucao, detalhe por pergunta)
          // A Malasia pediu "average score": com o limite de tentativas, a nota
          // do aluno e a media do que ele fez.
          rawData.sessions = [
            { id: 'solo:avg', kind: 'solo_avg', startedAt: resumoSolo.last,
              endedAt: resumoSolo.last, players: Number(resumoSolo.people) },
            { id: 'solo:all', kind: 'solo', startedAt: resumoSolo.last,
              endedAt: resumoSolo.last, players: Number(resumoSolo.attempts) },
            ...(rawData.sessions || []),
          ];
        }

        // No explicit session and the quiz file has no lastSessionStats
        // (quiz only ever played in solo): fall back to the most recent
        // session in the DB so the report is never blank when data exists.
        let sessaoEfetiva = sessaoPedida;
        if (!sessaoEfetiva && (!rawData.lastSessionStats || rawData.lastSessionStats.length === 0) && rawData.sessions && rawData.sessions.length > 0) {
          sessaoEfetiva = rawData.sessions[0].id;
        }
        if (sessaoEfetiva === 'solo:avg') {
          // Uma linha por PESSOA = media das tentativas dela.
          //
          // `accuracy` e a media das acuracias POR TENTATIVA (correct sobre
          // respondidas), com cada tentativa pesando igual — que e o que
          // "media" quer dizer. Como toda tentativa do mesmo quiz tem o mesmo
          // numero de perguntas, isso coincide com o total agregado na pratica.
          //
          // Sem detalhe por pergunta (`answers: []`): uma media nao mapeia
          // questao a questao. Quem quiser isso troca para "All attempts".
          const linhas = db.prepare(
            `SELECT p.client_id AS clientId, p.real_name AS realName, p.account AS account,
                    ${displayNameSql} AS displayName, p.username AS username,
                    p.avatar_3d_id AS avatar3dId,
                    COUNT(*)        AS attempts,
                    AVG(sp.points)  AS avgPoints,
                    AVG(sp.correct) AS avgCorrect,
                    AVG(sp.unanswered) AS avgUnanswered,
                    AVG(sp.correct + sp.incorrect + sp.unanswered) AS avgTotal,
                    AVG(ROUND((1.0 * sp.correct / MAX(1, sp.correct + sp.incorrect + sp.unanswered)) * 10000) / 100.0) AS avgAccuracy
               FROM sessions s
               JOIN session_players sp ON sp.session_id = s.id
               JOIN players p ON p.id = sp.player_id
               ${displayNameJoin}
              WHERE s.mode = 'solo' AND (s.quiz_id = ? OR s.quiz_id = ?)
              GROUP BY sp.player_id
              ORDER BY avgPoints DESC`
          ).all(quizId, idSemJson) as any[];

          rawData.lastSessionStats = linhas.map((l) => {
            const correction = nameCorrections[l.clientId || l.realName || ''];
            const nome = correction || l.realName;
            const displayName = correction || l.displayName || l.realName;
            const tentativas = Number(l.attempts) || 0;
            // O sufixo so aparece para quem tentou mais de uma vez — deixa
            // explicito que a linha e uma media, nao uma tentativa unica.
            const rotulo = tentativas > 1 ? `${nome} (avg of ${tentativas})` : nome;
            return {
              clientId: l.clientId,
              username: rotulo,
              realName: l.realName,
              account: l.account || null,
              displayName: tentativas > 1 ? `${displayName} (avg of ${tentativas})` : displayName,
              avatarUrl: l.avatar3dId ? `/api/avatar3d/r3/icons/${l.avatar3dId}` : null,
              points: Math.round(Number(l.avgPoints) || 0),
              // Agregados EXPLICITOS: a pagina os usa direto quando existem, em
              // vez de recomputar a partir de `answers` (aqui vazio).
              accuracy: Math.round((Number(l.avgAccuracy) || 0) * 100 + Number.EPSILON) / 100,
              correctCount: Math.round((Number(l.avgCorrect) || 0) * 100 + Number.EPSILON) / 100,
              totalCount: Math.round((Number(l.avgTotal) || 0) * 100 + Number.EPSILON) / 100,
              unanswered: Math.round((Number(l.avgUnanswered) || 0) * 100 + Number.EPSILON) / 100,
              attemptsCount: tentativas,
              answers: [],
              connected: false,
            };
          });
          rawData.selectedSession = 'solo:avg';
        } else if (sessaoEfetiva === 'solo:all') {
          // Uma linha por TENTATIVA, nao por pessoa. Quem praticou tres vezes
          // aparece tres vezes, com o numero da tentativa ao lado do nome —
          // assim da para ver a evolucao, e nada e escondido. O preco, que vale
          // dizer em voz alta: quem tentou mais pesa mais nas estatisticas por
          // pergunta.
          const linhas = db.prepare(
            `SELECT p.client_id AS clientId, p.real_name AS realName, p.account AS account,
                    ${displayNameSql} AS displayName, p.username AS username,
                    p.avatar_3d_id AS avatar3dId, sp.points AS points, sp.answers_json AS answersJson,
                    ROW_NUMBER() OVER (PARTITION BY sp.player_id ORDER BY s.started_at) AS tentativa,
                    COUNT(*)     OVER (PARTITION BY sp.player_id)                       AS total
               FROM sessions s
               JOIN session_players sp ON sp.session_id = s.id
               JOIN players p ON p.id = sp.player_id
               ${displayNameJoin}
              WHERE s.mode = 'solo' AND (s.quiz_id = ? OR s.quiz_id = ?)
              ORDER BY sp.points DESC`
          ).all(quizId, idSemJson) as any[];

          rawData.lastSessionStats = linhas.map((l) => {
            let answers: any[] = [];
            try { answers = JSON.parse(l.answersJson || '[]'); } catch { answers = []; }
            const correction = nameCorrections[l.clientId || l.realName || ''];
            const nome = correction || l.realName;
            const displayName = correction || l.displayName || l.realName;
            return {
              clientId: l.clientId,
              // Keep the original attempt label and identity key separate from the display name.
              username: Number(l.total) > 1 ? `${nome} (${l.tentativa}/${l.total})` : nome,
              realName: l.realName,
              account: l.account || null,
              displayName: Number(l.total) > 1 ? `${displayName} (${l.tentativa}/${l.total})` : displayName,
              avatarUrl: l.avatar3dId ? `/api/avatar3d/r3/icons/${l.avatar3dId}` : null,
              points: l.points,
              answers,
              connected: false,
            };
          });
          rawData.selectedSession = 'solo:all';
        } else if (sessaoEfetiva) {
          const linhas = db.prepare(
            `SELECT p.client_id AS clientId, p.real_name AS realName, p.account AS account,
                    ${displayNameSql} AS displayName, p.username AS username,
                    p.avatar_3d_id AS avatar3dId, sp.points AS points, sp.rank AS rank,
                    sp.answers_json AS answersJson
               FROM session_players sp
               JOIN players p ON p.id = sp.player_id
               ${displayNameJoin}
              WHERE sp.session_id = ?
              ORDER BY sp.rank ASC`
          ).all(sessaoEfetiva) as any[];

          rawData.lastSessionStats = linhas.map((l) => {
            let answers: any[] = [];
            try { answers = JSON.parse(l.answersJson || '[]'); } catch { answers = []; }
            return {
              clientId: l.clientId,
              username: l.username,
              realName: l.realName,
              account: l.account || null,
              displayName: nameCorrections[l.clientId || l.realName || ''] || l.displayName || l.realName,
              avatarUrl: l.avatar3dId ? `/api/avatar3d/r3/icons/${l.avatar3dId}` : null,
              points: l.points,
              answers,
              connected: false,
            };
          });
          rawData.selectedSession = sessaoPedida;
        }

        // The default view is the quiz file's own `lastSessionStats`, written by
        // the manager's browser when a live game ends. It only carries the
        // abbreviated name the player joined with, so a report opened without
        // picking a session showed "Muhamad Muzakir" where the AD says "Muhamad
        // Ridhwan Bin Mohd Muzakir". Resolve it like the rows above: abbreviated
        // name -> the AD account behind it -> full name. A name two accounts
        // share stays abbreviated, and a manual correction always wins.
        if ((hasDisplayNames || hasAbbrevDisplayNames) && Array.isArray(rawData.lastSessionStats)) {
          const fullNameOf = hasDisplayNames
            ? db.prepare(
              `SELECT MIN(n.full_name) AS fullName, COUNT(DISTINCT LOWER(i.account)) AS accounts
                 FROM ldap_identities i
                 LEFT JOIN account_display_names n ON n.account = LOWER(i.account)
                WHERE LOWER(i.display_name) = LOWER(?)`
            )
            : db.prepare(
              `SELECT NULL AS fullName, COUNT(DISTINCT LOWER(i.account)) AS accounts
                 FROM ldap_identities i
                WHERE LOWER(i.display_name) = LOWER(?)`
            );
          const abbreviatedFullNameOf = hasAbbrevDisplayNames
            ? db.prepare(
              `SELECT ab.full_name AS fullName
                 FROM abbrev_display_names ab
                WHERE ab.abbrev = LOWER(?)
                  AND NOT EXISTS (SELECT 1 FROM ldap_identities i3 WHERE LOWER(i3.display_name) = LOWER(?))
                LIMIT 1`
            )
            : null;
          rawData.lastSessionStats = rawData.lastSessionStats.map((player: any) => {
            const name = String(player?.realName || '').trim();
            if (!name || (player.displayName && player.displayName !== name)) return player;
            const found = fullNameOf.get(name) as { fullName: string | null; accounts: number } | undefined;
            if (found && Number(found.accounts) === 1 && found.fullName) {
              return { ...player, displayName: found.fullName };
            }
            if (found && Number(found.accounts) === 0 && abbreviatedFullNameOf) {
              const abbreviated = abbreviatedFullNameOf.get(name, name) as { fullName: string } | undefined;
              if (abbreviated?.fullName) return { ...player, displayName: abbreviated.fullName };
            }
            return player;
          });
        }
        // AD account (sAMAccountName) for the Excel export. Rows built from the
        // database already carry it; rows from the quiz file's lastSessionStats
        // are resolved by client id, then by a display name only one account uses.
        if (Array.isArray(rawData.lastSessionStats)) {
          const byClient = db.prepare(
            `SELECT account FROM players WHERE client_id = ? AND account IS NOT NULL AND account <> '' LIMIT 1`
          );
          const byName = db.prepare(
            `SELECT MIN(account) AS account, COUNT(DISTINCT LOWER(account)) AS n
               FROM ldap_identities WHERE LOWER(display_name) = LOWER(?)`
          );
          let byAbbrev: any = null;
          try {
            byAbbrev = db.prepare(`SELECT account FROM abbrev_display_names WHERE abbrev = LOWER(?) AND account IS NOT NULL`);
          } catch {}
          rawData.lastSessionStats = rawData.lastSessionStats.map((player: any) => {
            if (!player || player.account) return player;
            let account: string | null = null;
            try {
              if (player.clientId) account = (byClient.get(player.clientId) as any)?.account || null;
              const name = String(player.realName || '').trim();
              if (!account && name) {
                const r = byName.get(name) as any;
                if (r && Number(r.n) === 1) account = r.account;
              }
              // Joined before accounts were recorded: the unique AD match of the name.
              if (!account && name && byAbbrev) account = (byAbbrev.get(name) as any)?.account || null;
            } catch {}
            return account ? { ...player, account } : player;
          });
        }
        db.close();
      }
    } catch (e) {
      // O historico e um extra: se o banco nao abrir, o relatorio da ultima
      // sessao (que vem do arquivo) tem de continuar funcionando.
      rawData.sessionsError = String((e as any)?.message || e).slice(0, 120);
    }

    if (Array.isArray(rawData.lastSessionStats) && Array.isArray(rawData.questions)) {
      const questions: any[] = rawData.questions;
      const byId = new Map(questions.map((q, i) => [q?.qid, i]));
      for (const player of rawData.lastSessionStats) {
        const answers: any[] = player?.answers;
        if (!Array.isArray(answers) || !answers.some(a => a?.qid)) continue;

        // Count the original draw, including questions removed since the attempt.
        const correct = answers.filter(a => a.isCorrect).length;
        const unanswered = answers.filter(a => Array.isArray(a.selected)
          ? a.selected.length === 0
          : a.selectedAnswer == null || a.selectedAnswer === -1 || a.selectedAnswer === 'Not answered').length;
        const answered = answers.length - unanswered;
        player.totalCount = answers.length;
        player.correctCount = correct;
        player.unanswered = unanswered;
        player.accuracy = answered ? Math.round(correct / answered * 100) : 0;

        // The page indexes answers by file position. A matching id always wins.
        const aligned: any[] = questions.map(() => ({ notAsked: true }));
        for (const answer of answers) {
          const index = byId.get(answer.qid);
          if (index !== undefined) {
            aligned[index] = answer;
          } else {
            const i = answer.questionIndex;
            if (aligned[i]?.notAsked && questions[i]?.question === answer.questionTitle) aligned[i] = answer;
          }
        }
        player.answers = aligned;
      }
    }

    return NextResponse.json(rawData);
  } catch (error: any) {
    return NextResponse.json({ error: 'Server error: ' + error.message }, { status: 500 });
  }
}
