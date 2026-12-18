export const DAILY_MOTIVATIONS: string[] = [
  "Bugün aklından geçenleri birkaç satırla paylaşmaya ne dersin?",
  "Kendine ayıracağın birkaç dakika, zihnini hafifletmeye yardımcı olur.",
  "Küçük bir not bile duygularını fark etmen için değerli bir adımdır.",
  "Bugün bedeninin ve ruhunun sana söylediklerini dinleyip yazabilirsin.",
  "Her yeni gün, hislerini güvenle ifade edebileceğin temiz bir sayfadır.",
  "Bugün seni gülümseten veya düşündüren ufak bir anı not etmek ister misin?",
  "Duygularını kelimelere dökmek, yükünü biraz olsun hafifletebilir.",
  "Kendinle sakin bir sohbet için bugünün sayfası seni bekliyor.",
  "Bugün nasıl hissettiğini birkaç cümleyle kayıt altına alabilirsin.",
  "İçinden geçenleri olduğu gibi yazmak, kendine gösterdiğin bir özen biçimidir.",
  "Bugünkü enerjini ve aklındaki düşünceleri paylaşarak güne iz bırakabilirsin.",
  "Kısa bir nefes al ve bugün senin için nasıl geçtiğini birkaç satırda anlat.",
  "Hislerini yazmak, doktorunun seni daha yakından anlamasına da destek olur.",
  "Bugün yaşadığın küçük bir iyiliği veya zorluğu burada güvenle paylaşabilirsin.",
  "Her satır, bu süreçte kendine verdiğin değerin bir göstergesidir.",
  "Aklında dönüp duran bir düşünce varsa onu kağıda bırakıp rahatlayabilirsin.",
  "Bugünün duygusunu tek bir paragrafta bile olsa ifade etmek çok kıymetlidir.",
  "Kendine nazik davran ve bugün neler hissettiğini dürüstçe not al.",
  "Günlüğün, yargılanmadan içini dökebileceğin sakin alanın.",
  "Bugün seni rahatlatan bir şeyi veya paylaşmak istediğin bir hissi yazabilirsin.",
  "Adım adım ilerlerken bugünkü duygularını da yanına not etmek ister misin?",
  "Sadece birkaç dakika ayırıp bugünün özetini kendin için bırakabilirsin.",
  "Düşüncelerini yazıya aktarmak, zihninde biraz daha fazla ferahlık açabilir.",
  "Bugün kendine nasıl hissettiğini sordun mu? Cevabını buraya yazabilirsin.",
  "Bu sayfa senin; bugün içinden geçenleri dilediğin gibi paylaşabilirsin.",
];

/**
 * Tarihe göre (YYYY-MM-DD) her gün farklı bir motivasyon/CTA cümlesi döndürür.
 * Aynı gün içinde sabit kalır, ertesi gün yeni bir cümleye geçer.
 */
export function getDailyMotivation(dateISO: string): string {
  let hash = 0;
  for (let i = 0; i < dateISO.length; i++) {
    hash = (hash * 31 + dateISO.charCodeAt(i)) >>> 0;
  }
  const index = hash % DAILY_MOTIVATIONS.length;
  return DAILY_MOTIVATIONS[index];
}
