-- Memes (Meus / Da igreja) passam a aceitar GIF em video (18/12/2026):
-- os GIFs do WhatsApp sao .mp4 curtos sem som. Limite continua 5 MB.
update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime']
 where id = 'memes';
