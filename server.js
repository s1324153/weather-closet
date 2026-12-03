'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// .envを外部パッケージなしで読み込む
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}

const PORT = Number(process.env.PORT || 8080);
const schema = {
  type: 'object', additionalProperties: false,
  properties: {
    outfitTitle: { type: 'string' },
    weather: { type: 'object', additionalProperties: false, properties: {
      condition: { type: 'string' }, temperature: { type: ['number', 'null'] },
      precipitationProbability: { type: ['number', 'null'] }, windSpeed: { type: ['number', 'null'] }
    }, required: ['condition', 'temperature', 'precipitationProbability', 'windSpeed'] },
    outfit: { type: 'object', additionalProperties: false, properties: {
      top: { type: ['object','null'], additionalProperties: false, properties: { name:{type:'string'}, color:{type:'string'}, description:{type:'string'} }, required:['name','color','description'] },
      bottom: { type: ['object','null'], additionalProperties: false, properties: { name:{type:'string'}, color:{type:'string'}, description:{type:'string'} }, required:['name','color','description'] },
      outer: { type: ['object','null'], additionalProperties: false, properties: { name:{type:'string'}, color:{type:'string'}, description:{type:'string'} }, required:['name','color','description'] },
      shoes: { type: ['object','null'], additionalProperties: false, properties: { name:{type:'string'}, color:{type:'string'}, description:{type:'string'} }, required:['name','color','description'] },
      accessories: { type:'array', items:{type:'string'} }
    }, required:['top','bottom','outer','shoes','accessories'] },
    stylingAdvice: { type:'string' },
    background: { type:'object', additionalProperties:false, properties: {
      locationTheme:{type:'string'}, weatherEffect:{type:'string',enum:['sun','cloud','rain','snow','wind']},
      dayNight:{type:'string',enum:['day','night']}, description:{type:'string'}
    }, required:['locationTheme','weatherEffect','dayNight','description'] }
  }, required:['outfitTitle','weather','outfit','stylingAdvice','background']
};

function send(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve,reject)=>{
    let body=''; req.on('data',chunk=>{ body+=chunk; if(body.length>50000){reject(new Error('入力が大きすぎます'));req.destroy();} });
    req.on('end',()=>{ try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('リクエストJSONを読み取れません')); } });
    req.on('error',reject);
  });
}
const server = http.createServer(async (req,res)=>{
  if (req.method === 'OPTIONS') { res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS','Access-Control-Allow-Headers':'Content-Type'}); return res.end(); }
  const pathname = new URL(req.url,'http://localhost').pathname;
  if (pathname === '/api/health') return send(res,200,{ok:true,openAIConfigured:Boolean(process.env.OPENAI_API_KEY)});
  if (pathname === '/api/outfit' && req.method === 'POST') {
    if (!process.env.OPENAI_API_KEY) return send(res,503,{error:'OpenAI APIキーが未設定です。.envを作成し、OPENAI_API_KEYを設定してください。'});
    try {
      const input=await readBody(req);
      if (!input.destination || !input.date || !input.startTime || !input.endTime || !input.weather) return send(res,400,{error:'場所、日付、時間、天気の情報が必要です。'});
      const instructions = `あなたは日本の気候とファッションに詳しいスタイリストです。ユーザーの好みを尊重し、性別で服を固定せず、入力された天気予報・時間・目的に実用的なコーデを日本語で提案してください。天気データにない事実は作らず、予報なしの場合はweatherの数値をnullにし、天候を推測してはいけません。雨なら雨具や濡れにくい靴、風や寒暖差にも配慮します。場所の雰囲気は背景テーマに反映してください。指定のJSON Schemaに厳密に従ってください。服の色は日本語で具体的にし、weatherの数値は渡された天気データと一致させてください。`;
      const response=await fetch('https://api.openai.com/v1/chat/completions',{
        method:'POST', headers:{'Authorization':`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify({model:process.env.OPENAI_MODEL || 'gpt-6-luna',messages:[
          {role:'system',content:instructions},
          {role:'user',content:`次の条件でコーデを提案してください。\n${JSON.stringify(input)}`}
        ],response_format:{type:'json_schema',json_schema:{name:'weather_closet_outfit',strict:true,schema}}})
      });
      const payload=await response.json();
      if(!response.ok) return send(res,response.status===401?401:502,{error:payload.error?.message || 'OpenAI APIへの接続に失敗しました。APIキーと利用状況を確認してください。'});
      const content=payload.choices?.[0]?.message?.content;
      if(!content) return send(res,502,{error:'AIから空の回答が返りました。もう一度お試しください。'});
      let result;
      try { result=JSON.parse(content); } catch { return send(res,502,{error:'AIのJSONを解析できませんでした。もう一度お試しください。'}); }
      return send(res,200,{result});
    } catch(err) { return send(res,400,{error:err.message || 'リクエストの処理に失敗しました。'}); }
  }
  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); return fs.createReadStream(path.join(__dirname,'index.html')).pipe(res);
  }
  if (req.method === 'GET' && pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
  send(res,404,{error:'ページが見つかりません。'});
});
server.listen(PORT,()=>console.log(`weather-closet running at http://localhost:${PORT}`));
