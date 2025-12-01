// --- CÀI ĐẶT CẦN THIẾT: npm install express mysql2/promise multer cors path ---
const express = require('express');
const mysql = require('mysql2/promise');
const multer = require('multer');
const path = require('path');
const cors = require('cors');   
const fs = require('fs'); 
const { randomUUID } = require('crypto'); // Sử dụng để tạo ID ngẫu nhiên

const app = express();
const port = 3000;
const HOST = 'localhost'; 

// --- 1. Cấu hình Database (THAY THẾ THÔNG TIN CỦA BẠN) ---
const dbConfig = {
  host: HOST,
  user: 'root',        
  password: '123456',    
  database: 'hotelgo', 
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

console.log("🔥 FILE ĐANG CHẠY");
const db = mysql.createPool(dbConfig);
console.log('Đã tạo Pool kết nối MySQL.');

// --- HÀM TẠO ID NGẪU NHIÊN VÀ ĐƠN GIẢN (VARCHAR 10) ---
const generateId = (prefix) => {
    // Tạo 6 chữ số ngẫu nhiên
    const randomNum = Math.floor(100000 + Math.random() * 900000); 
    return `${prefix}${randomNum}`; // Ví dụ: ACC123456
};

// --- 2. Cấu hình Multer (Lưu trữ tệp tin trên đĩa) ---
const uploadDir = path.join(__dirname, 'uploads');

const ensureUploadsDirectory = () => {
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir);
        console.log(`Đã tạo thư mục lưu trữ: ${uploadDir}`);
    }
};
ensureUploadsDirectory();

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ storage: storage });

// --- 3. Middleware ---
app.use(cors()); 
app.use(express.json()); 
app.use('/uploads', express.static(uploadDir));

/// ----------------------------------------------------
///-------------------- POST API -----------------------

// --- API ĐĂNG NHẬP (KHÔNG THAY ĐỔI) ---
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Thiếu tên đăng nhập hoặc mật khẩu.' });
    }

    try {
        const sql = 'SELECT idaccount, role, accountName FROM account WHERE accountName = ? AND password = ?';
        const [rows] = await db.execute(sql, [username, password]);

        if (rows.length === 1) {
            const user = rows[0];
            res.status(200).json({
                success: true,
                message: 'Đăng nhập thành công.',
                idaccount: user.idaccount,
                username: user.accountName, // Sử dụng accountName làm username
                role: user.role 
            });
        } else {
            res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
        }
    } catch (error) {
        console.error('LỖI KHI ĐĂNG NHẬP:', error);
        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi xử lý đăng nhập.' });
    }
});

// --- API TẠO TÀI KHOẢN MỚI (ĐĂNG KÝ) - ID được tạo trên Server ---
app.post('/api/upload-account', async (req, res) => {
    // Dữ liệu chung cho bảng account
    const { accountName, password, role } = req.body;
    // Dữ liệu chi tiết cho bảng customer hoặc hotels
    const { customerName, Email, gender, number, customerAddress, 
            hotelName, hotelAddress, imageHotelURL, phoneNumber } = req.body; // <-- ĐÃ THÊM phoneNumber
            
    // Kiểm tra trường bắt buộc
    if (!accountName || !password || !role) {
        return res.status(400).json({ success: false, message: 'Thiếu các trường account bắt buộc (accountName, password, role).' });
    }
    if (!['customer', 'hotel'].includes(role)) {
        return res.status(400).json({ success: false, message: 'Vai trò (role) không hợp lệ. Phải là "customer" hoặc "hotel".' });
    }

    const newIdaccount = generateId('ACC');
    
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // 1. Thêm vào bảng 'account'
        let sql = 'INSERT INTO account (idaccount, accountName, password, role) VALUES (?, ?, ?, ?)';
        await connection.execute(sql, [newIdaccount, accountName, password, role]);

        // 2. Thêm vào bảng chi tiết tương ứng
        if (role === 'customer') {
            if (!customerName) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: 'Thiếu customerName cho vai trò customer.' });
            }
            // idcustomer sẽ được tạo dựa trên idaccount
            const newIdcustomer = newIdaccount.replace('ACC', 'CUS'); 
            sql = `
                INSERT INTO customer (idcustomer, customerName, Email, gender, number, customerAddress, idaccount) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `;
            await connection.execute(sql, [newIdcustomer, customerName, Email, gender, number, customerAddress, newIdaccount]);
            
        } else if (role === 'hotel') {
            if (!hotelName) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: 'Thiếu hotelName cho vai trò hotel.' });
            }
            // idhotels sẽ được tạo dựa trên idaccount
            const newIdhotels = newIdaccount.replace('ACC', 'HTL'); 
            sql = `
                INSERT INTO hotels (idhotels, hotelName, Email, phoneNumber, setupDate, status, hotelAddress, imageHotelURL, idaccount) 
                VALUES (?, ?, ?, ?, CURDATE(), 1, ?, ?, ?)
            `; // <-- ĐÃ THÊM phoneNumber vào cột và giá trị
            await connection.execute(sql, [newIdhotels, hotelName, Email, phoneNumber, hotelAddress, imageHotelURL, newIdaccount]); // <-- ĐÃ TRUYỀN phoneNumber
        }

        await connection.commit();
        res.status(201).json({ 
            success: true, 
            message: `Đăng ký tài khoản ${role} thành công.`, 
            idaccount: newIdaccount // Trả về ID đã tạo
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }
        console.error('LỖI KHI TẠO TÀI KHOẢN MỚI:', error);
        
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ success: false, message: 'Lỗi: Tên đăng nhập (accountName) đã tồn tại.' });
        }
        
        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi đăng ký.' });
    } finally {
        if (connection) {
            connection.release();
        }
    }
});

// --- API THÊM KHÁCH SẠN MỚI - ID được tạo trên Server ---
app.post("/api/upload-hotel", async (req, res) => {
    const { hotelName, Email, phoneNumber, hotelAddress, imageHotelURL, idaccount } = req.body; // <-- ĐÃ THÊM phoneNumber
    
    // Các trường bắt buộc tối thiểu
    if (!hotelName || !idaccount) {
        return res.status(400).json({ success: false, message: 'Thiếu các trường bắt buộc: hotelName, idaccount.' });
    }

    const newIdhotels = generateId('HTL'); // ID được tạo
    
    try {
        const sql = `
            INSERT INTO hotels (idhotels, hotelName, Email, phoneNumber, setupDate, status, hotelAddress, imageHotelURL, idaccount) 
            VALUES (?, ?, ?, ?, CURDATE(), 1, ?, ?, ?)
        `; // <-- ĐÃ THÊM phoneNumber vào cột và giá trị
        const [result] = await db.execute(sql, [newIdhotels, hotelName, Email, phoneNumber, hotelAddress, imageHotelURL, idaccount]); // <-- ĐÃ TRUYỀN phoneNumber

        res.status(201).json({
            success: true,
            message: 'Đã thêm khách sạn mới thành công.',
            idhotels: newIdhotels // Trả về ID đã tạo
        });
    } catch (error) {
        console.error('LỖI KHI THÊM KHÁCH SẠN:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            // Lỗi có thể xảy ra nếu idaccount đã được sử dụng cho một khách sạn khác
            return res.status(409).json({ success: false, message: `Lỗi: idaccount đã được sử dụng cho khách sạn khác.` });
        }
        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ success: false, message: `Lỗi: idaccount '${idaccount}' không tồn tại trong bảng account.` });
        }
        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi thêm khách sạn.' });
    }
});

// --- API THÊM PHÒNG MỚI - ID được tạo trên Server ---
app.post("/api/upload-room", async (req, res) => {
    const { roomName, priceroom, roomType, bedType, quantityPeople, amenities, idhotel } = req.body; 

    // Các trường bắt buộc tối thiểu
    if (!roomName || !priceroom || !idhotel) {
        return res.status(400).json({ success: false, message: 'Thiếu các trường bắt buộc: roomName, priceroom, idhotel.' });
    }
    
    const newIdroom = generateId('ROM'); // ID được tạo

    try {
        const sql = `
            INSERT INTO room (idroom, roomName, priceroom, roomType, bedType, quantityPeople, amenities, idhotel) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `;
        const [result] = await db.execute(sql, [newIdroom, roomName, priceroom, roomType, bedType, quantityPeople, amenities, idhotel]);

        res.status(201).json({
            success: true,
            message: 'Đã thêm phòng mới thành công.',
            idroom: newIdroom // Trả về ID đã tạo
        });
    } catch (error) {
        console.error('LỖI KHI THÊM PHÒNG:', error);

        // Xử lý lỗi khóa ngoại (Foreign Key) - Nếu idhotel không tồn tại
        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ success: false, message: `Lỗi: idhotel '${idhotel}' không tồn tại trong bảng hotels.` });
        }

        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi thêm phòng.' });
    }
});

// --- API THÊM ĐẶT PHÒNG MỚI - ID được tạo trên Server ---
app.post("/api/upload-reservation", async (req, res) => {
    const { idcustomer, idroom, customerName, checkinDate, checkoutDate, pricetotal, description, status } = req.body;

    if (!idcustomer || !idroom || !checkinDate || !checkoutDate || !pricetotal || !status) {
        return res.status(400).json({ success: false, message: 'Thiếu các trường bắt buộc cho đặt phòng.' });
    }

    const newIdreservation = generateId('RES'); // ID được tạo
    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // 1. KIỂM TRA TRÙNG LẶP THỜI GIAN (DATE OVERLAP CHECK)
        // Công thức kiểm tra trùng lặp: startA < endB AND endA > startB
        const overlapSql = `
            SELECT 
                idreservation
            FROM 
                reservation
            WHERE 
                idroom = ? 
                AND status == 'reserved' -- kiểm tra với các phòng đã đặt
                AND status == 'checked-in' -- kiểm tra với các phòng đang có khách
                AND (
                    checkinDate < ? -- checkinDate mới < checkoutDate cũ
                    AND checkoutDate > ? -- checkoutDate mới > checkinDate cũ
                )
                FOR UPDATE
        `;
        // Lưu ý: 'FOR UPDATE' được thêm vào cuối truy vấn SELECT trong transaction
        // để khóa các bản ghi được chọn cho đến khi transaction kết thúc (ngăn chặn Race Condition)
        
        const [overlappingReservations] = await connection.execute(overlapSql, [
            idroom, 
            checkoutDate, // Đây là endB
            checkinDate   // Đây là startB
        ]);

        if (overlappingReservations.length > 0) {
            // Nếu tìm thấy trùng lặp, rollback và trả về lỗi nghiệp vụ (HTTP 409 Conflict)
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: 'Phòng đã được đặt trước trong khoảng thời gian này. Vui lòng chọn ngày khác.',
                error: 'DATE_OVERLAP' // Mã lỗi để Client nhận biết
            });
        }

        // 2. TẠO ĐẶT PHÒNG MỚI (Nếu không có trùng lặp)
        const insertSql = `
            INSERT INTO reservation (idreservation, idcustomer, idroom, customerName, checkinDate, checkoutDate, pricetotal, description, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        await connection.execute(insertSql, [newIdreservation, idcustomer, idroom, customerName, checkinDate, checkoutDate, pricetotal, description, status]);

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Đặt phòng đã được tạo thành công.',
            idreservation: newIdreservation // Trả về ID đã tạo
        });
    } catch (error) {
        if (connection) {
            await connection.rollback();
        }
        console.error('LỖI KHI TẠO ĐẶT PHÒNG:', error);

        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ success: false, message: 'Lỗi Khóa Ngoại: idcustomer hoặc idroom không tồn tại.' });
        }

        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi tạo đặt phòng.' });
    } finally {
        if (connection) {
            connection.release();
        }
    }
});

// --- API XỬ LÝ TẢI ẢNH LÊN (IDIMAGE là AUTO_INCREMENT) ---
app.post('/api/upload-image', upload.single('image'), async (req, res) => {
  
  // Lấy idroom từ req.body (trường văn bản từ form data)
  const idroom = req.body.idroom; 
  
  // Kiểm tra tính hợp lệ của dữ liệu
  if (!idroom || !req.file) {
      // Nếu có tệp đã lưu nhưng idroom thiếu, hãy xóa tệp đã lưu
      if (req.file) fs.unlinkSync(req.file.path); 
      return res.status(400).json({ success: false, message: 'Thiếu idroom hoặc tệp ảnh.' });
  }

  // Thông tin tệp tin đã được Multer xử lý
  const { filename, path: filePath } = req.file;

  // Xây dựng URL đầy đủ để Client truy cập ảnh
  const webPath = path.join('uploads', filename).replace(/\\/g, '/'); 
  const imageUrl = `http://${HOST}:${port}/${webPath}`; 

  try {
    // Chèn idroom và imageUrl vào bảng images
    const sql = 'INSERT INTO images (idroom, imageUrl) VALUES (?, ?)';
    const [result] = await db.execute(sql, [idroom, imageUrl]);

    res.status(201).json({
      success: true,
      message: 'Ảnh đã được tải lên và lưu đường dẫn vào MySQL thành công.',
      idimage: result.insertId, // IDIMAGE được tự động tạo
      idroom: idroom,
      imageUrl: imageUrl 
    });
  } catch (error) {
    console.error('LỖI KHI LƯU DB:', error);
    
    // Nếu có lỗi DB (ví dụ: lỗi Foreign Key), xóa tệp ảnh đã lưu
    fs.unlinkSync(filePath); 

    // Xử lý lỗi khóa ngoại (Foreign Key)
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
        return res.status(400).json({ success: false, message: `Lỗi: idroom '${idroom}' không tồn tại trong bảng room.` });
    }
    
    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi lưu DB.' });
  }
});

// --- API THÊM REVIEW (IDREVIEW là AUTO_INCREMENT) ---
app.post("/api/upload-reviews", async (req, res) => {
    // idreview là AUTO_INCREMENT, nên không cần trong body
    const { idcustomer, idhotel, rating, comment } = req.body; 

    // Các trường bắt buộc tối thiểu
    if (!idcustomer || !idhotel || rating === undefined || rating < 1 || rating > 5) {
        return res.status(400).json({ success: false, message: 'Thiếu các trường bắt buộc (idcustomer, idhotel, rating hợp lệ).' });
    }

    try {
        const sql = `
            INSERT INTO review (idcustomer, idhotel, rating, comment, createdAt) 
            VALUES (?, ?, ?, ?, NOW())
        `;
        const [result] = await db.execute(sql, [idcustomer, idhotel, rating, comment]);

        res.status(201).json({
            success: true,
            message: 'Đánh giá đã được thêm thành công.',
            idreview: result.insertId // Trả về ID tự động
        });
    } catch (error) {
        console.error('LỖI KHI THÊM REVIEW:', error);

        if (error.code === 'ER_NO_REFERENCED_ROW_2') {
            return res.status(400).json({ success: false, message: 'Lỗi Khóa Ngoại: idcustomer hoặc idhotel không tồn tại.' });
        }

        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi thêm đánh giá.' });
    }
});

// --- API TÌM KIẾM PHÒNG (POST /api/searchRooms) ---
/**
 * API tìm kiếm phòng.
 * Nhận tiêu chí tìm kiếm qua Request Body (SearchRoomRequest).
 * Nhận tiêu chí sắp xếp qua Query Parameter (sortBy).
 * * Request Body (JSON):
 * {
 *     "location": "Hanoi",
 *     "checkinDate": "2024-12-01",
 *     "checkoutDate": "2024-12-05",
 *     "minPrice": 500000,
 *     "maxPrice": 2000000,
 *     "quantityPeople": 2
 * }
 * * Query Parameter: ?sort=price_asc hoặc ?sort=price_desc
 */
app.post("/api/searchRooms", async (req, res) => {
    console.log("REQ BODY:", req.body);
    console.log("REQ QUERY:", req.query);

  // Lấy các tham số lọc từ Request Body
  const { location, checkinDate, checkoutDate, minPrice, maxPrice, quantityPeople } = req.body;
  
  // Lấy tham số sắp xếp từ Query String
  const sortBy = req.query.sort; 

  let query = `
    SELECT 
        r.*, 
        h.hotelName, h.hotelAddress, h.phoneNumber, h.Email, h.imageHotelURL
    FROM 
        room r
    JOIN 
        hotels h ON r.idhotel = h.idhotels
    WHERE 1=1
  `;
  const queryParams = [];

  // 1. Điều kiện Địa điểm (location) - Tìm kiếm thành phố/địa chỉ trong địa chỉ khách sạn
  if (location && location.trim() !== "") {
      query += " AND h.hotelAddress LIKE ?";
      queryParams.push(`%${location}%`); 
  }

  // 2. Điều kiện Số lượng người (quantityPeople)
  if (quantityPeople && !isNaN(parseInt(quantityPeople))) {
      query += " AND r.quantityPeople >= ?";
      queryParams.push(parseInt(quantityPeople));
  }

  // 3. Điều kiện Giá (minPrice, maxPrice)
  if (minPrice && !isNaN(parseInt(minPrice))) {
      query += " AND r.priceroom >= ?";
      queryParams.push(parseInt(minPrice));
  }
  if (maxPrice && !isNaN(parseInt(maxPrice))) {
      query += " AND r.priceroom <= ?";
      queryParams.push(parseInt(maxPrice));
  }

  // 4. Điều kiện Khả dụng (checkinDate và checkoutDate)
  if (checkinDate && checkoutDate) {
      // Kiểm tra xem phòng có BẤT KỲ đặt phòng nào bị TRÙNG LẶP về thời gian 
      // VỚI trạng thái 'reserved' hoặc 'checked_in' hay không (sử dụng NOT EXISTS)
      query += `
          AND NOT EXISTS (
              SELECT 1 
              FROM hotelgo.reservation res
              WHERE res.idroom = r.idroom 
              AND res.status IN ('reserved', 'checked_in') 
              AND (
                  res.checkinDate < ? -- Ngày checkout yêu cầu phải lớn hơn ngày checkin cũ
                  AND res.checkoutDate > ? -- Ngày checkin yêu cầu phải nhỏ hơn ngày checkout cũ
              )
          )
      `;
      // Truyền tham số cho NOT EXISTS:
      queryParams.push(checkoutDate); 
      queryParams.push(checkinDate); 
  }
  
  // 5. Xử lý logic Sắp xếp (sortBy)
  let order = "r.priceroom ASC"; // Mặc định: Giá thấp đến cao
  
  switch (sortBy) {
    case 'price_desc':
      order = "r.priceroom DESC"; // Giá cao đến thấp
      break;
    case 'price_asc':
      order = "r.priceroom ASC"; // Giá thấp đến cao (giống mặc định, nhưng explicit)
      break;
    // Thêm các kiểu sắp xếp khác tại đây trong tương lai (ví dụ: 'rating_desc', 'name_asc')
    default:
      // Nếu không có giá trị hoặc giá trị không hợp lệ, giữ nguyên mặc định.
      break;
  }

  // Thêm điều kiện sắp xếp
  query += ` ORDER BY ${order}`;

  try {
      console.log('SQL Query:', query, 'Params:', queryParams);
      const [rows] = await db.execute(query, queryParams);
      
      res.json({
          success: true,
          data: rows,
          count: rows.length,
          message: `Tìm thấy ${rows.length} phòng thỏa mãn điều kiện.`
      });
  } catch (error) {
      console.error('LỖI KHI TÌM KIẾM PHÒNG:', error);
      res.status(500).json({ 
          success: false, 
          message: "Lỗi máy chủ nội bộ khi tìm kiếm phòng.",
          error: error.message
      });
  }
});

/**
 * Endpoint Tìm kiếm Khách sạn (/api/search-hotels)
 * Phương thức: POST (nhận Request Body)
 * Payload: HotelSearchRequest
 * Trả về: List<Hotel>
 * Logic: Xây dựng truy vấn động, lọc theo tất cả các tiêu chí, và kiểm tra
 * xem Khách sạn có đủ số lượng phòng (quantityRoom) khả dụng (không bị trùng lịch đặt)
 * và thỏa mãn các điều kiện phòng (quantityPeople, minPrice, maxPrice) hay không.
 */
app.post('/api/search-hotels', async (req, res) => {
    try {
        // 1. Lấy tham số từ body (tất cả đều là tùy chọn)
        const {
            location,
            checkinDate,
            checkoutDate,
            quantityPeople,
            minPrice,
            maxPrice,
            quantityRoom
        } = req.body;

        const params = [];
        let havingRoomCount = quantityRoom || 1; // Mặc định phải có ít nhất 1 phòng

        // 2. Xây dựng truy vấn động
        // Chúng ta sử dụng subquery để kiểm tra số lượng phòng có sẵn thỏa mãn điều kiện
        // (bao gồm cả điều kiện giá/số người và điều kiện khả dụng)

        let baseQuery = `
            SELECT h.*
            FROM hotels h
            WHERE 1=1
        `;

        // --- Lọc theo Khách sạn (Location) ---
        if (location) {
            baseQuery += ` AND h.hotelAddress LIKE ?`;
            params.push(`%${location}%`);
        }

        // --- Bắt đầu Subquery kiểm tra khả dụng và điều kiện phòng ---
        // Subquery này sẽ đếm số phòng thỏa mãn tất cả các tiêu chí (số người, giá) VÀ không bị trùng lịch đặt.
        let roomSubquery = `
            AND (
                SELECT COUNT(r.idroom)
                FROM room r
                WHERE r.idhotel = h.idhotels
        `;

        // Lọc theo Số lượng người
        if (quantityPeople) {
            roomSubquery += ` AND r.quantityPeople >= ?`;
            params.push(quantityPeople);
        }

        // Lọc theo Giá
        if (minPrice) {
            roomSubquery += ` AND r.priceroom >= ?`;
            params.push(minPrice);
        }
        if (maxPrice) {
            roomSubquery += ` AND r.priceroom <= ?`;
            params.push(maxPrice);
        }

        // --- Kiểm tra Khả dụng (Chỉ khi có đủ ngày và số lượng phòng yêu cầu) ---
        if (checkinDate && checkoutDate && havingRoomCount > 0) {
            // Lọc ra các phòng KHÔNG bị trùng lịch đặt trong khoảng ngày đã cho
            // (checkinDate, checkoutDate)
            
            // Subquery lấy ID của các phòng BỊ trùng lịch đặt
            const overlappingRoomIdsQuery = `
                SELECT DISTINCT idroom
                FROM reservation
                WHERE reservation.idroom = r.idroom -- Lọc trong phòng hiện tại của outer query
                AND (
                    (checkinDate <= ? AND checkoutDate > ?) -- Ngày đặt phòng bắt đầu trước hoặc đúng ngày checkin và kết thúc sau checkin (Overlap)
                    OR
                    (checkinDate < ? AND checkoutDate >= ?) -- Ngày đặt phòng bắt đầu sau checkin nhưng trước checkout và kết thúc sau hoặc đúng checkout (Overlap)
                )
            `;
            
            // Thêm tham số ngày cho subquery:
            // (checkinDate, checkinDate) và (checkoutDate, checkoutDate)
            roomSubquery += `
                AND r.idroom NOT IN (${overlappingRoomIdsQuery})
            `;
            
            // Thêm các tham số ngày vào params (4 lần)
            params.push(checkinDate, checkinDate, checkoutDate, checkoutDate);
        }


        // Đóng Subquery và áp dụng điều kiện số lượng phòng tối thiểu (quantityRoom)
        roomSubquery += `
                ) >= ?
            `;
        params.push(havingRoomCount); // Thêm quantityRoom/1 vào params

        baseQuery += roomSubquery;


        // 3. Thực thi truy vấn
        console.log('--- Truy vấn Tìm kiếm Khách sạn ---');
        console.log('Query:', baseQuery);
        console.log('Params:', params);
        
        const [hotels] = await db.query(baseQuery, params);

        if (hotels.length === 0) {
            return res.status(200).json([]);
        }

        // 4. Trả về kết quả
        // Dữ liệu trả về khớp với model Hotel.kt (như yêu cầu của client)
        res.json(hotels); 

    } catch (error) {
        console.error('LỖI KHI TÌM KIẾM KHÁCH SẠN:', error);
        res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi tìm kiếm khách sạn.", error: error.message });
    }
});

/**
 * Endpoint tìm kiếm khách sạn thỏa mãn các điều kiện TÙY CHỌN:
 * * Tham số truy vấn (query parameters) - TẤT CẢ ĐỀU LÀ TÙY CHỌN:
 * - location (string): Khớp một phần với hotelAddress (LIKE).
 * - checkinDate (YYYY-MM-DD): Phải đi kèm với checkoutDate.
 * - checkoutDate (YYYY-MM-DD): Phải đi kèm với checkinDate.
 * - quantityPeople (int): Phòng có quantityPeople >= yêu cầu.
 * - minPrice (int): priceroom >= minPrice.
 * - maxPrice (int): priceroom <= maxPrice.
 * - quantityRoom (int): Số lượng phòng trống có sẵn >= yêu cầu (sử dụng HAVING).
 */
app.get('/api/get-hotels', async (req, res) => {
    // 1. Lấy tham số và chuẩn bị giá trị (Tất cả đều là tùy chọn)
    const {
        location,
        checkinDate,
        checkoutDate,
        quantityPeople,
        minPrice,
        maxPrice,
        quantityRoom
    } = req.query;

    // Chuyển đổi và kiểm tra giá trị nếu có (Sử dụng null nếu không tồn tại)
    const qP = quantityPeople ? parseInt(quantityPeople) : null;
    const mP = minPrice ? parseInt(minPrice) : null;
    const xP = maxPrice ? parseInt(maxPrice) : null;
    const qR = quantityRoom ? parseInt(quantityRoom) : null;

    // --- 2. Kiểm tra tính hợp lệ của các tham số số nếu chúng được cung cấp ---

    if (quantityPeople && (isNaN(qP) || qP <= 0)) {
        return res.status(400).json({ success: false, message: "quantityPeople không hợp lệ (phải là số nguyên dương)." });
    }
    if ((minPrice || maxPrice) && (isNaN(mP) || isNaN(xP) || (mP !== null && mP < 0) || (xP !== null && xP < 0) || (mP !== null && xP !== null && mP > xP))) {
        return res.status(400).json({ success: false, message: "minPrice hoặc maxPrice không hợp lệ (phải là số không âm và minPrice <= maxPrice)." });
    }
    if (quantityRoom && (isNaN(qR) || qR <= 0)) {
        return res.status(400).json({ success: false, message: "quantityRoom không hợp lệ (phải là số nguyên dương)." });
    }
    // Ràng buộc ngày tháng: Phải có cả hai ngày
    if ((checkinDate && !checkoutDate) || (!checkinDate && checkoutDate)) {
        return res.status(400).json({ success: false, message: "checkinDate và checkoutDate phải được cung cấp cùng nhau để kiểm tra lịch trống." });
    }

    // --- 3. Xây dựng Truy vấn SQL Động ---

    const subqueryConditions = []; // Điều kiện cho bảng 'room' trong Subquery
    const subqueryValues = [];     // Giá trị cho Subquery

    // 3a. Điều kiện giá phòng (minPrice - maxPrice)
    if (mP !== null && xP !== null) {
        subqueryConditions.push("r.priceroom BETWEEN ? AND ?");
        subqueryValues.push(mP, xP);
    } else if (mP !== null) {
         subqueryConditions.push("r.priceroom >= ?");
         subqueryValues.push(mP);
    } else if (xP !== null) {
        subqueryConditions.push("r.priceroom <= ?");
        subqueryValues.push(xP);
    }

    // 3b. Điều kiện sức chứa (quantityPeople)
    if (qP !== null) {
        subqueryConditions.push("r.quantityPeople >= ?");
        subqueryValues.push(qP);
    }

    // 3c. Điều kiện khả dụng (Trùng lịch đặt - chỉ áp dụng khi có cả 2 ngày)
    let overlapCondition = "";
    if (checkinDate && checkoutDate) {
        overlapCondition = `
            AND NOT EXISTS (
                SELECT 1
                FROM reservation res
                WHERE
                    res.idroom = r.idroom
                    -- Chỉ xét các trạng thái đang chặn phòng mới (Đã đặt hoặc Đã vào)
                    AND res.status IN ('reserved', 'checked-in') 
                    -- Điều kiện trùng lịch (Overlap): Start1 < End2 AND End1 > Start2
                    -- Start1/End1: Khoảng tìm kiếm, Start2/End2: Khoảng đã đặt
                    AND ( ? < res.checkoutDate AND ? > res.checkinDate )
            )
        `;
        // Thêm giá trị cho điều kiện trùng lịch
        subqueryValues.push(checkinDate, checkoutDate);
    }

    // Ghép các điều kiện Subquery lại
    const roomWhereClause = subqueryConditions.length > 0 ?
        "AND " + subqueryConditions.join(" AND ") : "";

    // Lắp ráp Subquery tính số phòng có sẵn
    const availableRoomsSubquery = `
        (
            SELECT
                COUNT(r.idroom)
            FROM
                room r
            WHERE
                r.idhotel = h.idhotels
                ${roomWhereClause}
                ${overlapCondition}
        )
    `;

    // --- 4. Điều kiện Main Query (Tìm Khách sạn) ---

    const mainConditions = []; // Điều kiện cho bảng 'hotels'
    const mainQueryValues = []; // Giá trị cho Main Query (WHERE và HAVING)

    // 4a. Điều kiện Địa điểm (location - LIKE)
    if (location) {
        mainConditions.push("h.hotelAddress LIKE CONCAT('%', ?, '%')");
        mainQueryValues.push(location);
    }

    // Ghép các điều kiện Main Query lại
    const hotelWhereClause = mainConditions.length > 0 ?
        "WHERE " + mainConditions.join(" AND ") : "";

    // 4b. Điều kiện HAVING (Số lượng phòng yêu cầu)
    let havingClause = "";
    if (qR !== null) {
        havingClause = "HAVING available_rooms_count >= ?";
        mainQueryValues.push(qR);
    }

    // --- 5. Lắp ráp SQL Hoàn chỉnh ---

    const sql = `
        SELECT
            h.idhotels,
            h.hotelName,
            h.hotelAddress,
            h.imageHotelURL,
            h.Email,
            h.phoneNumber,
            h.setupDate,
            h.status,
            h.idaccount,
            -- Subquery tính số lượng phòng có sẵn
            ${availableRoomsSubquery} AS available_rooms_count
        FROM
            hotels h
        ${hotelWhereClause}
        ${havingClause}
        ORDER BY
            h.hotelName;
    `;

    // Tổng hợp tất cả các giá trị theo đúng thứ tự xuất hiện trong SQL
    const finalValues = [...subqueryValues, ...mainQueryValues];
    
    // 6. Thực thi truy vấn
    try {
        console.log('Bắt đầu tìm kiếm khách sạn với điều kiện:', req.query);
        console.log('SQL:', sql);
        console.log('Final Values:', finalValues);
        
        // Giả định `db.query` là hàm thực thi truy vấn như trong code gốc
        const [rows] = await db.query(sql, finalValues);

        if (rows.length === 0) {
            return res.json({
                success: true,
                message: `Không tìm thấy khách sạn nào thỏa mãn điều kiện tìm kiếm.`,
                hotels: []
            });
        }
        
        // Trả về danh sách khách sạn cùng với số lượng phòng có sẵn
        res.json({
            success: true,
            message: `Tìm thấy ${rows.length} khách sạn thỏa mãn.`,
            hotels: rows.map(row => ({
                ...row,
                available_rooms_count: parseInt(row.available_rooms_count)
            }))
        });

    } catch (error) {
        console.error('LỖI KHI TÌM KIẾM KHÁCH SẠN:', error);
        res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi truy vấn khách sạn." });
    }
});


// --------------------------------------------------------------
// ----------------------- GET API -------------------
app.get("/", (req, res) => {
  res.send("🔥 Server đang chạy OK!");
});
app.get("/test-db", async (req, res) => {
    console.log("🔥 TEST ROUTE HIT");
  try {
    const [rows] = await db.query("SELECT * FROM images");
    res.json(rows)
  } catch (err) {
    res.status(500).json({ error: "❌ Lỗi kết nối MySQL!\n"});
  }
});

app.get("/api/hotels/by-account/:idaccount", async (req, res) => {
  const idaccount = req.params.idaccount;

  try {
    const [rows] = await db.query(
      "SELECT * FROM hotels WHERE idaccount = ?", [idaccount]
    );
    
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: `Không tìm thấy khách sạn liên kết với idaccount: ${idaccount}` });
    }
    
    res.json(rows[0]); 
  } catch (error) {
    console.error('LỖI KHI LẤY KHÁCH SẠN THEO ACCOUNT:', error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi truy vấn khách sạn." });
  }
});
app.get("/api/images/:idroom", async (req, res) => {
  const idroom = req.params.idroom;

  try {
    const [rows] = await db.query(
      "SELECT * FROM images WHERE idroom = ?", [idroom]
    );
    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Lỗi server" });
  }
});

app.get("/api/hotels", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM hotels");
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/rooms/:idhotel", async (req, res) => {
  const idhotel = req.params.idhotel;

  try {
    const [rows] = await db.query("SELECT * FROM room WHERE idhotel = ?", [idhotel]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/vouchers/:idhotel", async (req, res) => {
  const idhotel = req.params.idhotel;

  try {
    const [rows] = await db.query("SELECT * FROM voucher WHERE idhotel = ?", [idhotel]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/reviews/:idhotel", async (req, res) => {
  const idhotel = req.params.idhotel;

  try {
    const [rows] = await db.query("SELECT * FROM review WHERE idhotel = ?", [idhotel]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/reservation/bycustomer/:idcustomer", async (req, res) => {
  const idcustomer = req.params.idcustomer;

  try {
    const [rows] = await db.query("SELECT * FROM reservation WHERE idcustomer = ?", [idcustomer]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/reservation/byroom/:idroom", async (req, res) => {
  const idroom = req.params.idroom;

  try {
    const [rows] = await db.query("SELECT * FROM reservation WHERE idroom = ?", [idroom]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/accounts", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM account");
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/hotels/:idhotels", async (req, res) => {
  const idhotels = req.params.idhotels;

  try {
    const [rows] = await db.query(
      "SELECT * FROM hotels WHERE idhotels = ?", [idhotels]
    );
    
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: `Không tìm thấy khách sạn với ID: ${idhotels}` });
    }
    
    res.json(rows[0]); 
  } catch (error) {
    console.error('LỖI KHI LẤY CHI TIẾT KHÁCH SẠN:', error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi truy vấn khách sạn." });
  }
});

app.get("/api/room/:idroom", async (req, res) => {
  const idroom = req.params.idroom;

  try {
    const [rows] = await db.query(
      "SELECT * FROM room WHERE idroom = ?", [idroom]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: `Không tìm thấy phòng với ID: ${idroom}` });
    }
    
    res.json(rows[0]); 
  } catch (error) {
    console.error('LỖI KHI LẤY CHI TIẾT PHÒNG:', error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi truy vấn phòng." });
  }
});

app.get("/api/customers", async (req, res) => {
  const idcustomer = req.params.idcustomer;

  try {
    const [rows] = await db.query("SELECT * FROM customer");
    res.json(rows); 
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/customer/:idcustomer", async (req, res) => {
  const idcustomer = req.params.idcustomer;

  try {
    const [rows] = await db.query(
      "SELECT * FROM customer WHERE idcustomer = ?", [idcustomer]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: `Không tìm thấy khách hàng với ID: ${idcustomer}` });
    }
    
    res.json(rows[0]); 
  } catch (error) {
    console.error('LỖI KHI LẤY CHI TIẾT KHÁCH HÀNG:', error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi truy vấn khách hàng." });
  }
});

app.get("/api/reservation/detail/:idreservation", async (req, res) => {
  const idreservation = req.params.idreservation;

  try {
    const [rows] = await db.query(
      "SELECT * FROM reservation WHERE idreservation = ?", [idreservation]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: `Không tìm thấy đặt phòng với ID: ${idreservation}` });
    }
    
    res.json(rows[0]); 
  } catch (error) {
    console.error('LỖI KHI LẤY CHI TIẾT ĐẶT PHÒNG:', error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ nội bộ khi truy vấn đặt phòng." });
  }
});

// --- API TÌM KIẾM PHÒNG THEO CITY, NGÀY VÀ SỐ NGƯỜI (CÓ SẮP XẾP) ---
// GET /api/search-rooms?city=Hanoi&checkinDate=2024-01-01&checkoutDate=2024-01-05&quantityPeople=2&sortBy=price_desc
app.get("/api/search-rooms", async (req, res) => {
    console.log("REQ QUERY:", req.query);

  // Lấy các tham số từ query string (city, checkinDate, checkoutDate, quantityPeople, sortBy)
  // 'sortBy' sẽ chứa chuỗi kiểu sắp xếp, ví dụ: 'price_asc', 'price_desc'
  const { city, checkinDate, checkoutDate, quantityPeople, sortBy } = req.query;

  let query = `
    SELECT 
        r.*, 
        h.hotelName, h.hotelAddress, h.phoneNumber, h.Email, h.imageHotelURL
    FROM 
        room r
    JOIN 
        hotels h ON r.idhotel = h.idhotels
    WHERE 1=1
  `;
  const queryParams = [];

  // 1. Điều kiện Thành phố (city)
  if (city && city.trim() !== "") {
      // Sử dụng LIKE để tìm kiếm thành phố trong địa chỉ.
      query += " AND h.hotelAddress LIKE ?";
      queryParams.push(`%${city}%`); 
  }

  // 2. Điều kiện Số lượng người (quantityPeople)
  if (quantityPeople && !isNaN(parseInt(quantityPeople))) {
      // Tìm phòng có sức chứa lớn hơn hoặc bằng số lượng yêu cầu
      query += " AND r.quantityPeople >= ?";
      queryParams.push(parseInt(quantityPeople));
  }

  // 3. Điều kiện Khả dụng (checkinDate và checkoutDate)
  if (checkinDate && checkoutDate) {
      // Kiểm tra xem phòng có BẤT KỲ đặt phòng nào bị TRÙNG LẶP về thời gian 
      // VỚI trạng thái 'reserved' hoặc 'checked_in' hay không (sử dụng NOT EXISTS)
      query += `
          AND NOT EXISTS (
              SELECT 1 
              FROM hotelgo.reservation res
              WHERE res.idroom = r.idroom 
              AND res.status IN ('reserved', 'checked_in') 
              AND (
                  res.checkinDate < ? -- Ngày checkout yêu cầu phải lớn hơn ngày checkin cũ
                  AND res.checkoutDate > ? -- Ngày checkin yêu cầu phải nhỏ hơn ngày checkout cũ
              )
          )
      `;
      // Truyền tham số cho NOT EXISTS:
      queryParams.push(checkoutDate); 
      queryParams.push(checkinDate); 
  }
  
  // 4. Xử lý logic Sắp xếp (sortBy)
  let order = "r.priceroom ASC"; // Mặc định: Giá thấp đến cao
  
  switch (sortBy) {
    case 'price_desc':
      order = "r.priceroom DESC"; // Giá cao đến thấp
      break;
    case 'price_asc':
      order = "r.priceroom ASC"; // Giá thấp đến cao (giống mặc định, nhưng explicit)
      break;
    // Thêm các kiểu sắp xếp khác tại đây trong tương lai (ví dụ: 'rating_desc', 'name_asc')
    default:
      // Nếu không có giá trị hoặc giá trị không hợp lệ, giữ nguyên mặc định.
      break;
  }

  // Thêm điều kiện sắp xếp
  query += ` ORDER BY ${order}`;

  try {
      console.log('SQL Query:', query, 'Params:', queryParams);
      const [rows] = await db.execute(query, queryParams);
      
      res.json({
          success: true,
          data: rows,
          count: rows.length,
          message: `Tìm thấy ${rows.length} phòng thỏa mãn điều kiện.`
      });
  } catch (error) {
      console.error('LỖI KHI TÌM KIẾM PHÒNG:', error);
      res.status(500).json({ 
          success: false, 
          message: "Lỗi máy chủ nội bộ khi tìm kiếm phòng.",
          error: error.message
      });
  }
});

// -----------------------------------------------
// --- 5. Khởi động Server ---
app.listen(port, () => {
  console.log(`Server Node.js đang chạy tại http://${HOST}:${port}`);
});

function splitAddress(address) {
    // Tách theo dấu phẩy
    const parts = address.split(",").map(p => p.trim());

    // Phần cuối là thành phố
    const city = parts.pop();

    // Phần kế cuối là quận/huyện
    const district = parts.pop();

    // Phần còn lại ghép lại -> địa chỉ chi tiết
    const detail = parts.join(", ");

    return {
        city,
        district,
        detail
    };
}
