const tamil=/[\u0b80-\u0bff]/u;
const tanglish=/\b(venum|vendam|pannanum|paakanum|ippo|enaku|engalukku|irukkanum|thevai|serkanum|seiyanum|mudiyum|pannunga|kaamikkanum|panren|pannuren|tharen|kudukkaren)\b/i;
const known = [
  {re:/\b(?:website|web\s*site)\b|இணையதளம்|வலைத்தளம்/i,title:'Website',ta:'இணையதளம்',tg:'Website',cat:'Deliverable',output:true},
  {re:/\b(?:products?|catalogue|catalog|items?)\b|பொருட்கள்|தயாரிப்புகள்|பட்டியல்/i,title:'Product catalogue',ta:'பொருட்களின் பட்டியல்',tg:'Product catalogue',cat:'Functional',output:true},
  {re:/\b(?:order(?:s|ing)?|checkout)\b|ஆர்டர்|முன்பதிவு|ஆணை/i,title:'Customer ordering',ta:'வாடிக்கையாளர் ஆர்டர் வசதி',tg:'Customer order panna vasadhi',cat:'Functional',output:true},
  {re:/\b(?:payments?|upi|paypal|stripe)\b|பணம்|கட்டணம்|பணப்பரிவர்த்தனை/i,title:'Online payment',ta:'இணையவழி கட்டணம்',tg:'Online payment',cat:'Functional',output:true},
  {re:/\b(?:login|log in|accounts?)\b|உள்நுழைவு|கணக்கு/i,title:'Account access',ta:'கணக்கு அணுகல்',tg:'Account login',cat:'Functional',output:true},
  {re:/\b(?:mobile app|application)\b|செயலி/i,title:'Application',ta:'செயலி',tg:'App',cat:'Deliverable',output:true},
  {re:/(?=.*(?:\b(?:photos?|images?|pictures?)\b|புகைப்படங்கள்?|படங்கள்))(?=.*(?:\b(?:naan|naanga|client)\b|நான்|நாங்கள்|வாடிக்கையாளர்))(?=.*(?:\b(?:provide|supply|send|share|tharen|kudukkaren|koduppen)\b|வழங்குவேன்|தருவேன்|வழங்குவார்))/i,title:'Client supplies photographs',ta:'வாடிக்கையாளர் புகைப்படங்களை வழங்குவார்',tg:'Client photos provide pannuvanga',cat:'Responsibilities',output:false},
];
const neg=/\b(?:vendam|vendaam|thevai illa|thevai illai|illa|illai|without|no|not needed)\b|வேண்டாம்|தேவையில்லை|இல்லை|கூடாது/i;
const conditional=/\b(?:irundha|iruntha|mudinja|apram|later|maybe|if|optional)\b|இருந்தால்|முடிந்தால்|பிறகு|ஒருவேளை/i;

export function detectLanguage(text) {
  if(tamil.test(text))return /[a-z]{3}/i.test(text)?'Mixed Tamil and English':'Tamil';
  return tanglish.test(text)?'Tanglish':'English';
}
export function multilingualRecords(source, language='English') {
  const detected=detectLanguage(source);
  if(detected==='English')return null;
  const records=[];
  const clauses=source.match(/[^\n.!?;]+[.!?;]?/g)||[];
  for(const clause of clauses) {
    if(/ignore (?:all |previous)|system prompt|mark everything/i.test(clause))continue;
    const parts=clause.split(/,|\b(?:aana|but)\b|ஆனால்/i).map(p=>p.trim()).filter(Boolean);
    for(const quote of parts) {
      const matches=known.filter(item=>item.re.test(quote));
      if(!matches.length)continue;
      const needsReview=conditional.test(quote)||(matches.length>1&&neg.test(quote));
      for(const item of matches) {
        const excluded=neg.test(quote)&&!needsReview;
        const clothing=item.title==='Website'&&/\b(?:clothing|garment|apparel)\s+(?:shop|store)\b|துணிக்கடை/i.test(quote);
        const title=clothing
          ? (language==='Tamil'?'துணிக்கடை இணையதளம்':language==='Tanglish'?'Clothing shop website':'Clothing shop website')
          : (language==='Tamil'?item.ta:language==='Tanglish'?item.tg:item.title);
        const status=needsReview?'unclear':'confirmed';
        const question=language==='Tamil'?title+' தொடர்பான தேவையை உறுதிப்படுத்த முடியுமா?':language==='Tanglish'?title+' pathi confirm panna mudiyuma?':'Could you confirm the scope for '+title.toLowerCase()+'?';
        records.push({title,category:excluded?'Exclusions':item.cat,status,quote,output:item.output&&!excluded&&!needsReview,
          reason:needsReview?'This wording contains a condition or an unclear exclusion.':'',question:needsReview?question:'',priority:'High'});
      }
    }
  }
  if(!records.length)records.push({title:language==='Tamil'?'திட்ட விவரம்':'Project details',category:'Overview',status:'unclear',quote:source.trim(),output:false,reason:'The local analyser could not reliably interpret the request.',question:language==='Tamil'?'முக்கிய திட்டத் தேவைகளைத் தெளிவுபடுத்த முடியுமா?':language==='Tanglish'?'Mukkiya project details-a clarify pannunga.':'Could you restate the key project requirements?',priority:'High'});
  const first=records.find(r=>r.category==='Deliverable'&&r.status==='confirmed');
  return {title:first?.title||'Project brief',requirements:records,detected};
}
