const test = require('node:test');
const assert = require('node:assert/strict');
require('ts-node').register({transpileOnly:true,compilerOptions:{module:'commonjs',moduleResolution:'node'}});
const {calculateSavings} = require('../src/lib/widgets/savings');
const account = {iban:'savings',name:'Reserve',opening_cents:10000,opening_at:'2026-11-01T10:00:00Z',archived:false};
const row = {source:'pay',ref:'tx:deposit',other:'savings',cents:-715,day:'2026-11-02',at:'',currency:'EUR',hint:false,label:'Eigen rekening'};
const review = {source_iban:'pay',source_ref:row.ref,iban:'savings',anchor:'opening',include:true};
const run=(rows,entries=[],reviews=[])=>calculateSavings(account,entries,rows,reviews);
test('stortingen, opnames, dubbele koppelingen en meerdere betaalrekeningen',()=>{
  assert.equal(run([row,row,{...row,ref:'tx:out',cents:240},{...row,source:'pay2'}]).cents,11190);
});
test('andere spaarrekeningen en de spiegelboeking tellen niet mee',()=>{
  assert.equal(run([row,{...row,source:'savings',other:'pay',cents:715},{...row,ref:'tx:other',other:'another'}]).cents,10715);
});
test('peiltijd, dag zonder tijd en late boekingen',()=>{
  const ambiguous={...row,day:'2026-11-01'};
  assert.equal(run([ambiguous]).pending.length,1);
  assert.equal(run([ambiguous],[],[review]).cents,10715);
  assert.equal(run([ambiguous],[],[{...review,include:false}]).cents,10000);
  assert.equal(run([{...ambiguous,at:account.opening_at}]).cents,10000);
  assert.equal(run([{...ambiguous,at:'2026-11-01T10:01:00Z'}]).cents,10715);
  assert.equal(run([{...row,day:'2026-10-30'}]).cents,10000);
});
test('ontbrekende identifiers, valuta en tijd blijven ter beoordeling',()=>{
  for(const delta of [{day:''},{ref:'row:id'},{other:'',hint:true},{currency:'USD'}]){
    const result=run([{...row,...delta}]);assert.equal(result.cents,10000);assert.equal(result.pending.length,1);
  }
  assert.equal(run([{...row,other:'',hint:true}],[],[review]).cents,10715);
  assert.equal(run([{...row,currency:'USD'}],[],[review]).cents,10000);
});
test('rente, correcties en nieuwe afstemmingen behouden historie',()=>{
  const entry={iban:'savings',id:'1',kind:'rente',at:'2026-11-03T10:00:00Z',cents:12,note:''};
  const correction={...entry,id:'2',kind:'correctie',cents:-4};
  assert.equal(run([row],[entry,correction]).cents,10723);
  const reconciled=run([row],[entry,correction,{...entry,id:'3',kind:'afstemming',at:'2026-11-04T12:00:00Z',cents:12000}]);
  assert.equal(reconciled.cents,12000);assert.equal(reconciled.history.length,5);
});

test('achtcijferig Knab-spaarnummer en historische saldoveranderingen',()=>{
 const {validSavingsNumber}=require('../src/lib/widgets/savings');
 assert.equal(validSavingsNumber('01234567'),true);assert.equal(validSavingsNumber('1234'),false);
 const result=calculateSavings({...account,iban:'01234567'},[],[{...row,other:'01234567'}],[]);
 assert.deepEqual(result.trend,[100,107.15]);
});
test('gecorrigeerd beginsaldo laat oude peildagbeslissingen opnieuw beoordelen',()=>{
 const revised={...account,opening_revision:'new',opening_cents:5000};
 const previous={kind:'oud_beginsaldo',iban:account.iban,cents:10000,id:'old',at:'2026-11-05T12:00:00Z',note:''};
 const sameDay={...row,day:'2026-11-01'};
 const result=calculateSavings(revised,[previous],[sameDay],[review]);
 assert.equal(result.cents,5000);assert.equal(result.pending.length,1);assert.equal(result.history.length,2);
});