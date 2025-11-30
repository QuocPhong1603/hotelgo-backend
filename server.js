// --- CÀI ĐẶT CẦN THIẾT: npm install express mysql2/promise multer cors path ---
const express = require('express');
const mysql = require('mysql2/promise');
const multer = require('multer');
const path = require('path');
const cors = require('cors');   
const fs = require('fs'); // Thư viện hệ thống tập tin

const app = express();
const port = 3000;
const HOST = 'localhost'; // Đặt là 'localhost' hoặc IP máy tính của bạn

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

const db = mysql.createPool(dbConfig);
console.log('Đã tạo Pool kết nối MySQL.');

// --- 2. Cấu hình Multer (Lưu trữ tệp tin trên đĩa) ---
const uploadDir = path.join(__dirname, 'uploads');

// Hàm kiểm tra và tạo thư mục uploads nếu nó chưa tồn tại
const ensureUploadsDirectory = () => {
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir);
        console.log(`Đã tạo thư mục lưu trữ: ${uploadDir}`);
    }
};
ensureUploadsDirectory();

const storage = multer.diskStorage({
  // Định nghĩa thư mục đích
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  // Định nghĩa tên tệp tin
  filename: (req, file, cb) => {
    // Tạo tên tệp tin duy nhất
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// Khởi tạo Multer. Tệp tin sẽ được gửi dưới tên trường 'image'
const upload = multer({ storage: storage });

// --- 3. Middleware ---
app.use(cors()); // Cho phép ứng dụng Kotlin truy cập server
// Phục vụ (serve) các tệp ảnh tĩnh từ thư mục 'uploads'
app.use('/uploads', express.static(uploadDir));

/// ----------------------------------------------------
///-------------------- POST API -----------------------

// --- API ĐĂNG NHẬP MỚI ---
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Thiếu tên đăng nhập hoặc mật khẩu.' });
    }

    try {
        // Truy vấn bảng account để tìm tài khoản khớp
        const sql = 'SELECT idaccount, role, username FROM account WHERE username = ? AND password = ?';
        const [rows] = await db.execute(sql, [username, password]);

        if (rows.length === 1) {
            const user = rows[0];
            // Trả về thông tin đăng nhập thành công
            res.status(200).json({
                success: true,
                message: 'Đăng nhập thành công.',
                idaccount: user.idaccount,
                username: user.username,
                role: user.role // role: 'customer' hoặc 'hotel'
            });
        } else {
            // Không tìm thấy tài khoản hoặc mật khẩu không đúng
            res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
        }
    } catch (error) {
        console.error('LỖI KHI ĐĂNG NHẬP:', error);
        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi xử lý đăng nhập.' });
    }
});

// --- API TẠO TÀI KHOẢN MỚI (ĐĂNG KÝ) ---
app.post('/api/upload-account', async (req, res) => {
    // Dữ liệu chung cho bảng account
    const { idaccount, accountName, password, role } = req.body;
    // Dữ liệu chi tiết cho bảng customer hoặc hotels (sử dụng destructuring để lấy các trường liên quan)
    const { idcustomer, customerName, Email, gender, number, customerAddress, 
            idhotels, hotelName, hotelAddress, imageHotelURL } = req.body;

    if (!idaccount || !accountName || !password || !role) {
        return res.status(400).json({ success: false, message: 'Thiếu các trường account bắt buộc (idaccount, accountName, password, role).' });
    }
    
    if (!['customer', 'hotel'].includes(role)) {
        return res.status(400).json({ success: false, message: 'Vai trò (role) không hợp lệ. Phải là "customer" hoặc "hotel".' });
    }
    
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // 1. Thêm vào bảng 'account'
        let sql = 'INSERT INTO account (idaccount, accountName, password, role) VALUES (?, ?, ?, ?)';
        await connection.execute(sql, [idaccount, accountName, password, role]);

        // 2. Thêm vào bảng chi tiết tương ứng
        if (role === 'customer') {
            if (!idcustomer || !customerName) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: 'Thiếu các trường customer bắt buộc (idcustomer, customerName).' });
            }
            sql = `
                INSERT INTO customer (idcustomer, customerName, Email, gender, number, customerAddress, idaccount) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `;
            await connection.execute(sql, [idcustomer, customerName, Email, gender, number, customerAddress, idaccount]);
            
        } else if (role === 'hotel') {
            if (!idhotels || !hotelName) {
                await connection.rollback();
                return res.status(400).json({ success: false, message: 'Thiếu các trường hotel bắt buộc (idhotels, hotelName).' });
            }
            // setupDate = CURDATE(), status = 1 (Active)
            sql = `
                INSERT INTO hotels (idhotels, hotelName, Email, setupDate, status, hotelAddress, imageHotelURL, idaccount) 
                VALUES (?, ?, ?, CURDATE(), 1, ?, ?, ?)
            `;
            await connection.execute(sql, [idhotels, hotelName, Email, hotelAddress, imageHotelURL, idaccount]);
        }

        await connection.commit();
        res.status(201).json({ 
            success: true, 
            message: `Đăng ký tài khoản ${role} thành công.`, 
            idaccount: idaccount 
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }
        console.error('LỖI KHI TẠO TÀI KHOẢN MỚI:', error);
        
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ success: false, message: 'Lỗi: ID tài khoản hoặc tên đăng nhập đã tồn tại.' });
        }
        
        res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi đăng ký.' });
    } finally {
        if (connection) {
            connection.release();
        }
    }
});

// --- 4. Route Xử lý Tải ảnh lên và Lưu DB ---
// Endpoint: /api/upload-image (upload.single('image') xử lý tệp tin)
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
      idimage: result.insertId,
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

app.post("/api/upload-hotel", async (req, res) => {
  const { idhotels, hotelName, Email, hotelAddress, imageHotelURL, idaccount } = req.body;
  
  // Các trường bắt buộc tối thiểu
  if (!idhotels || !hotelName || !idaccount) {
    return res.status(400).json({ success: false, message: 'Thiếu các trường bắt buộc: idhotels, hotelName, idaccount.' });
  }

  try {
    const sql = `
      INSERT INTO hotels (idhotels, hotelName, Email, setupDate, status, hotelAddress, imageHotelURL, idaccount) 
      VALUES (?, ?, ?, CURDATE(), 1, ?, ?, ?)
    `;
    // SetupDate được đặt tự động là ngày hiện tại (CURDATE()), status mặc định là 1 (Active)
    const [result] = await db.execute(sql, [idhotels, hotelName, Email, hotelAddress, imageHotelURL, idaccount]);

    res.status(201).json({
      success: true,
      message: 'Đã thêm khách sạn mới thành công.',
      idhotels: idhotels
    });
  } catch (error) {
    console.error('LỖI KHI THÊM KHÁCH SẠN:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: `Lỗi: idhotels '${idhotels}' hoặc idaccount đã tồn tại.` });
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
        return res.status(400).json({ success: false, message: `Lỗi: idaccount '${idaccount}' không tồn tại trong bảng account.` });
    }
    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi thêm khách sạn.' });
  }
});

app.post("/api/upload-room", async (req, res) => {
  const { idroom, roomName, priceroom, roomType, bedType, quantityPeople, amenities, idhotel } = req.body; 

  // Các trường bắt buộc tối thiểu
  if (!idroom || !roomName || !priceroom || !idhotel) {
    return res.status(400).json({ success: false, message: 'Thiếu các trường bắt buộc: idroom, roomName, priceroom, idhotel.' });
  }

  try {
    const sql = `
      INSERT INTO room (idroom, roomName, priceroom, roomType, bedType, quantityPeople, amenities, idhotel) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const [result] = await db.execute(sql, [idroom, roomName, priceroom, roomType, bedType, quantityPeople, amenities, idhotel]);

    res.status(201).json({
      success: true,
      message: 'Đã thêm phòng mới thành công.',
      idroom: idroom
    });
  } catch (error) {
    console.error('LỖI KHI THÊM PHÒNG:', error);

    if (error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ success: false, message: `Lỗi: idroom '${idroom}' đã tồn tại.` });
    }
    // Xử lý lỗi khóa ngoại (Foreign Key) - Nếu idhotel không tồn tại
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ success: false, message: `Lỗi: idhotel '${idhotel}' không tồn tại trong bảng hotels.` });
    }

    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi thêm phòng.' });
  }
});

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
    // createdAt được đặt tự động là thời điểm hiện tại (NOW())
    const [result] = await db.execute(sql, [idcustomer, idhotel, rating, comment]);

    res.status(201).json({
      success: true,
      message: 'Đánh giá đã được thêm thành công.',
      idreview: result.insertId
    });
  } catch (error) {
    console.error('LỖI KHI THÊM REVIEW:', error);

    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ success: false, message: 'Lỗi Khóa Ngoại: idcustomer hoặc idhotel không tồn tại.' });
    }

    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ khi thêm đánh giá.' });
  }
});

// -----------------------------------------------
// --- 5. Khởi động Server ---
app.listen(port, () => {
  console.log(`Server Node.js đang chạy tại http://${HOST}:${port}`);
});
app.get("/", (req, res) => {
  res.send("🔥 Server đang chạy OK!");
});
app.get("/test-db", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM images");
    // res.send("✔ MySQL kết nối thành công!!!");
    res.json(rows)
  } catch (err) {
    // res.send("❌ Lỗi kết nối MySQL!");
    res.status(500).json({ error: "❌ Lỗi kết nối MySQL!\n"});
  }
});

// --------------------------------------------------------------
// ----------------------- GET API ------------------------------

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

//Lấy danh sách khách sạn
app.get("/api/hotels", async (req, res) => {
  try {
    const [rows] = await db.query("SELECT * FROM hotels");
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy danh sách phòng theo khách sạn
app.get("/api/rooms/:idhotel", async (req, res) => {
  const idhotel = req.params.idhotel;

  try {
    const [rows] = await db.query("SELECT * FROM room WHERE idhotel = ?", [idhotel]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy ảnh phòng
app.get("/api/images/:idroom", async (req, res) => {
  const idroom = req.params.idroom;

  try {
    const [rows] = await db.query("SELECT * FROM images WHERE idroom = ?", [idroom]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy danh sách voucher theo khách sạn
app.get("/api/vouchers/:idhotel", async (req, res) => {
  const idhotel = req.params.idhotel;

  try {
    const [rows] = await db.query("SELECT * FROM voucher WHERE idhotel = ?", [idhotel]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy review theo khách sạn
app.get("/api/reviews/:idhotel", async (req, res) => {
  const idhotel = req.params.idhotel;

  try {
    const [rows] = await db.query("SELECT * FROM review WHERE idhotel = ?", [idhotel]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy reservation theo idcustomer
app.get("/api/reservation/bycustomer/:idcustomer", async (req, res) => {
  const idcustomer = req.params.idcustomer;

  try {
    const [rows] = await db.query("SELECT * FROM reservation WHERE idcustomer = ?", [idcustomer]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy reservation theo idroom
app.get("/api/reservation/byroom/:idroom", async (req, res) => {
  const idroom = req.params.idroom;

  try {
    const [rows] = await db.query("SELECT * FROM reservation WHERE idroom = ?", [idroom]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

//Lấy danh sách account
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
    
    res.json(rows[0]); // Trả về đối tượng khách sạn duy nhất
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
    
    res.json(rows[0]); // Trả về đối tượng phòng duy nhất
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