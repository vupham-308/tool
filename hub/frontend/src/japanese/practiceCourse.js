import { prepareWords } from './practice33.js';

const themes = {
  26:['Hẹn giờ và liên lạc','Sinh hoạt cộng đồng','Cách chỉ định','Phân loại rác','Khám phá vũ trụ'],
  27:['Khả năng và cảm nhận','Nhà ở và âm thanh','Không gian và thời gian','Nhân vật và đồ dùng','Ước mơ và tương lai'],
  28:['Thói quen và tính cách','Cảm nhận và hàng hóa','Giải trí và nghề nghiệp','Gia đình và hội thoại','Thông báo và sự kiện'],
  29:['Trạng thái đồ vật','Xử lý sự cố','Đồ dùng và dịch vụ','Tìm đồ thất lạc','Địa điểm và tin tức'],
  30:['Sắp xếp đồ đạc','Lịch học và kế hoạch','Đồ vật trong nhà','Vị trí và dự phòng','Giấc mơ và cảm xúc'],
  31:['Dự định và đăng ký','Sự kiện và tổ chức','Địa điểm và gia đình','Du lịch và thi cử','Đời sống và lựa chọn'],
  32:['Sức khỏe và thời tiết','Triệu chứng và lời khuyên','Phương hướng và thiết bị','Mức độ và thể trạng','Vận may và tình cảm'],
  34:['Thao tác và dụng cụ','Đọc hướng dẫn và màu sắc','Hỏi ý kiến và trà đạo','Món ăn và định lượng','Nấu ăn theo hướng dẫn'],
  35:['Điều kiện và thao tác','Địa điểm và trải nghiệm','Thiết bị và cách dùng','Địa danh và cơ sở dịch vụ','Lời khuyên và tục ngữ'],
  36:['Thói quen và thay đổi','Hoạt động thường kỳ','Mức độ và nỗ lực','Giao tiếp lịch sự','Phương tiện và đời sống'],
  37:['Hành động và câu bị động','Sản xuất và phát minh','Sự kiện và con người','Địa danh và di sản','Nghệ thuật và truyền thuyết'],
  38:['Sinh hoạt và chăm sóc','Trường học và không gian','Sức khỏe và công việc','Thực hành và gia đình','Tính cách và quan hệ'],
  39:['Sự cố và cảm xúc','Đặc điểm và cảm nhận','Thiên tai và tình huống','Địa điểm và phục vụ','Giao tiếp và văn hóa'],
  40:['Đo lường và kiểm tra','Lịch trình và sự kiện','Đồ dùng và kích thước','Đơn vị và địa danh','Tin tức và tình huống'],
  41:['Trao nhận và quà tặng','Học tập và vật dụng','Gia đình và thiết bị','Giao tiếp và lời chúc','Truyện cổ tích'],
  42:['Thao tác và nghề nghiệp','Xã hội và giáo dục','Dụng cụ sinh hoạt','Mục đích và chi phí','Phát minh và chế biến'],
  43:['Tăng giảm và biến đổi','Dấu hiệu và cảm xúc','Đánh giá và tính cách','Dự đoán tình huống','Đi chơi và giao tiếp'],
  44:['Trạng thái và an toàn','Kích thước và cảm giác','Bữa ăn và khách sạn','Giao tiếp ở tiệm tóc','Trình tự và cách diễn đạt'],
  45:['Thông báo và giấy tờ','Tình huống khẩn cấp','Kế hoạch và sự kiện','Thi đấu và sinh hoạt','Đồng hồ và thói quen'],
  46:['Di chuyển và trường học','Nấu ăn và giao nhận','Thời điểm và liên hệ','Điện thoại lịch sự','Sự việc và trình tự'],
  47:['Sự kiện và âm thanh','Quan sát và dữ liệu','Khoa học và ý kiến','Nguồn tin và quan hệ','Con người và đời sống'],
  48:['Giao nhận và chăm sóc','Trường học và thời lượng','Xin phép và công việc','Gia đình và hoạt động','Tỉ lệ và thứ tự'],
  49:['Hành động kính ngữ','Lời chào và dịch vụ','Xưng hô và trường lớp','Học tập và nghiên cứu','Giải thưởng và sự kiện'],
  50:['Động từ khiêm nhường','Tiếp khách và giới thiệu','Lịch trình và tham quan','Ước mơ và cảm xúc','Cảm ơn và kinh nghiệm'],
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
