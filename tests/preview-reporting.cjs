const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const initSqlJs=require('../assets/vendor/sql-asm.js');
const context={window:{initSqlJs}, document:{createElement:()=>({}),head:{append:script=>script.onload()}}};
vm.createContext(context);vm.runInContext(fs.readFileSync('assets/preview-reporting.js','utf8'),context);
const api=context.window.NovaraPreviewReporting;
(async()=>{
 const snapshot={tickets:[{id:1,status:'open',created_at:'2026-11-29T12:00:00.000Z'},{id:2,status:'resolved',created_at:'2026-11-28 11:00:00'},{id:3,status:'open',created_at:'2026-11-27 10:00:00'}],ticket_messages:[{id:1,ticket_id:1,message:'Hello'}]};
 const run=(query,extra={})=>api.run({rawSql:{query,limit:500,...extra}},snapshot);
 assert.equal((await run('SELECT COUNT(*) AS total FROM tickets')).rows[0].total,3);
 assert.equal((await run("SELECT COUNT(*) AS total FROM tickets WHERE status='open'")).rows[0].total,2);
 assert.equal((await run('SELECT t.id,m.message FROM tickets t JOIN ticket_messages m ON t.id=m.ticket_id')).rows[0].message,'Hello');
 assert.equal((await run("SELECT id FROM tickets WHERE DATE(created_at)>=:start_date AND DATE(created_at)<=:end_date",{startDate:'2026-11-28',endDate:'2026-11-29'})).rowCount,2);
 assert.equal((await run("SELECT id FROM tickets WHERE created_at >= DATETIME('2026-11-29 00:00:00') AND created_at < DATETIME('2026-11-29 18:30:00')")).rowCount,1);
 assert.equal((await run('SELECT * FROM tickets',{limit:2})).truncated,true);
 const empty=await run("SELECT id FROM tickets WHERE status='missing'");assert.equal(empty.rowCount,0);assert.equal(empty.columns[0],'id');
 for(const sql of ['DELETE FROM tickets','SELECT * FROM tickets; DROP TABLE tickets',"WITH t AS (DELETE FROM tickets) SELECT * FROM t",'SELECT * FROM sqlite_master'])assert.throws(()=>api.validate(sql));
 await assert.rejects(run('SELECT nope FROM tickets'),/no such column/);
 console.log('Passed: query-dependent counts, filtering, joins, date parameters, row limits, empty results, invalid columns, and write rejection.');
})().catch(e=>{console.error(e);process.exitCode=1});
