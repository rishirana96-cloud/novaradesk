/* SQLite reports over this preview's fictional data; never reads a live workspace. */
(() => {
  let runtime;
  function loadSQLite() {
    if (!runtime) runtime = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'assets/vendor/sql-asm.js';
      script.onload = () => window.initSqlJs().then(resolve, reject);
      script.onerror = () => reject(new Error('The query engine could not load. Please refresh and retry.'));
      document.head.append(script);
    }).catch(error => { runtime = null; throw error; });
    return runtime;
  }
  const schema = {
    tickets: 'id ticket_number session_id status priority subject customer_query intent sentiment escalation_reason customer_name customer_phone customer_email agent_name created_at updated_at resolved_at resolution_note',
    ticket_messages: 'id ticket_id session_id sender_type sender_name message created_at',
    ticket_notes: 'id ticket_id author_name note created_at',
    chat_logs: 'id session_id user_message bot_reply intent sentiment sentiment_score rating resolved created_at',
    conversations: 'id session_id customer_name intent sentiment resolution_status started_at created_at message_count response_time_seconds confidence_score knowledge_used',
    messages: 'id conversation_id session_id sender message timestamp created_at'
  };
  const quote = value => '"' + value.replace(/"/g, '""') + '"';
  function validate(input) {
    const sql = String(input || '').trim().replace(/;\s*$/, '');
    if (!sql) throw new Error('Enter a SELECT query.');
    if (sql.length > 12000) throw new Error('The query is too long.');
    const stripped = sql.replace(/'(?:''|[^'])*'/g, "''");
    if (!/^(SELECT|WITH)\b/i.test(sql) || /;|--|\/\*|\*\//.test(stripped) || /\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|REPLACE|UPSERT|PRAGMA|ATTACH|DETACH|VACUUM|REINDEX|ANALYZE|RECURSIVE|LOAD_EXTENSION|RANDOMBLOB|ZEROBLOB|sqlite_master|sqlite_schema)\b/i.test(stripped)) {
      throw new Error('Only a single read-only SELECT or WITH query is allowed.');
    }
    return sql;
  }
  function cell(field, value) {
    if (value == null) return null;
    if (typeof value === 'boolean') return Number(value);
    if (typeof value === 'object') return JSON.stringify(value);
    if (/(?:_at|timestamp)$/.test(field) && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return value.replace('T',' ').replace(/\.\d+Z$/, '').replace(/Z$/, '');
    return value;
  }
  async function run(config, snapshot) {
    const sql = validate(config.rawSql.query);
    const SQL = await loadSQLite();
    const db = new SQL.Database();
    const limit = Math.max(1, Math.min(1000, Number(config.rawSql.limit) || 500));
    try {
      for (const [table, defaults] of Object.entries(schema)) {
        const rows = snapshot[table] || [];
        const fields = [...new Set([...defaults.split(' '), ...rows.flatMap(row => Object.keys(row))])];
        const numeric = new Set(['id','ticket_id','conversation_id','resolved','message_count','knowledge_used','response_time_seconds','confidence_score','sentiment_score']);
        db.run('CREATE TABLE ' + quote(table) + ' (' + fields.map(field => quote(field) + (numeric.has(field) ? ' NUMERIC' : ' TEXT')).join(',') + ')');
        if (!rows.length) continue;
        const insert = db.prepare('INSERT INTO ' + quote(table) + ' VALUES (' + fields.map(() => '?').join(',') + ')');
        try { for (const row of rows) insert.run(fields.map(field => cell(field, row[field]))); }
        finally { insert.free(); }
      }
      db.run('PRAGMA query_only = ON');
      const statement = db.prepare('SELECT * FROM (' + sql + ') LIMIT ' + (limit + 1));
      const rows = [];
      let columns;
      try {
        statement.bind({ ':start_date': config.rawSql.startDate || '', ':end_date': config.rawSql.endDate || '' });
        columns = statement.getColumnNames();
        while (statement.step()) rows.push(statement.getAsObject());
      } finally { statement.free(); }
      return { success:true, columns, rows:rows.slice(0,limit), rowCount:Math.min(rows.length,limit), limit, truncated:rows.length > limit };
    } finally { db.close(); }
  }
  window.NovaraPreviewReporting = { run, validate };
})();
