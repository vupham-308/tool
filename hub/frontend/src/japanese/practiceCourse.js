import { prepareWords } from './practice33.js';

const themes = {
  34:['Thao tác và dụng cụ','Đọc hướng dẫn và màu sắc','Hỏi ý kiến và trà đạo','Món ăn và định lượng','Nấu ăn theo hướng dẫn'],
  35:['Điều kiện và thao tác','Địa điểm và trải nghiệm','Thiết bị và cách dùng','Địa danh và cơ sở dịch vụ','Lời khuyên và tục ngữ'],
  36:['Thói quen và thay đổi','Hoạt động thường kỳ','Mức độ và nỗ lực','Giao tiếp lịch sự','Phương tiện và đời sống'],
  37:['Hành động và câu bị động','Sản xuất và phát minh','Sự kiện và con người','Địa danh và di sản','Nghệ thuật và truyền thuyết'],
  38:['Sinh hoạt và chăm sóc','Trường học và không gian','Sức khỏe và công việc','Thực hành và gia đình','Tính cách và quan hệ'],
  39:['Sự cố và cảm xúc','Đặc điểm và cảm nhận','Thiên tai và tình huống','Địa điểm và phục vụ','Giao tiếp và văn hóa'],
  40:['Đo lường và kiểm tra','Lịch trình và sự kiện','Đồ dùng và kích thước','Đơn vị và địa danh','Tin tức và tình huống'],
};

export function preparePracticeCourse(lesson,data) {
  const words=prepareWords(data);
  const stages=themes[lesson].map(title=>({title}));
  const width=Math.floor(words.length/stages.length), extra=words.length%stages.length;
  const batches=stages.map((_,index)=>{
    const start=index*width+Math.min(index,extra);
    return words.slice(start,start+width+Number(index<extra));
  });
  stages.forEach((stage,index)=>{stage.detail=batches[index].length+' mục từ · Luyện nghĩa, nghe, nói và ghép cặp';});
  return {words,stages,batches,routes:words.map(()=>[0,1])};
}
