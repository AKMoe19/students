require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const http = require('http');
const session = require('express-session');
const bcrypt = require('bcryptjs'); 
const { Server } = require('socket.io');
const rateLimit = require('express-rate-limit');
const cron = require('node-cron');

// Models
const Classroom = require('./models/Classroom');
const Student = require('./models/Student');
const User = require('./models/User');
const Transfer = require('./models/Transfer');

const app = express();

// --- 1. Settings & Basic Middleware ---
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server);

// --- 2. Session Configuration ---
app.use(session({
    secret: 'sms-secret-key-2026',
    resave: false,
    saveUninitialized: true,
    cookie: { maxAge: 24 * 60 * 60 * 1000 } // 1 day
}));

// --- 3. Rate Limiter ---
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, 
    max: 5, 
    message: 'Too many requests, please try again later.', // alert အစား message ကို သုံးပါ
    standardHeaders: true,
    legacyHeaders: false,
});

// --- 4. Database Connection ---
const dbURI = process.env.MONGO_URI || 'mongodb://localhost:27017/studentDB';
mongoose.connect(dbURI)
    .then(() => {
        const connectionType = dbURI.includes('mongodb+srv') ? 'Cloud Atlas' : 'Local MongoDB';
        console.log(`Connected to ${connectionType}...`);
    })
    .catch(err => console.log('DB Connection Error:', err));

// --- 5. Multer Storage Setup ---
const storage = multer.diskStorage({
    destination: './public/uploads/',
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage });

// --- 6. Auth Middlewares ---
async function checkAuth(req, res, next) {
    if (req.session && req.session.isLoggedIn) {
        try {
            let userData = await User.findById(req.session.user.id);
            if (!userData) {
                userData = await Student.findById(req.session.user.id);
            }
            if (!userData) {
                req.session.destroy();
                return res.redirect('/login');
            }
            req.user = userData;
            res.locals.user = userData;
            res.locals.path = req.path;
            next();
        } catch (err) {
            console.error("Auth Error:", err);
            res.redirect('/login');
        }
    } else {
        res.redirect('/login');
    }
}

function isAdmin(req, res, next) {
    if (req.user && req.user.role === 'Admin') return next();
    res.status(403).render('error', { title: 'Accept Denied', error: "Your aren't Admin!!" });
}

function isStaff(req, res, next) {
    if (req.user && (req.user.role === 'Staff' || req.user.role === 'Admin')) return next();
    res.status(403).render('error', { title: 'Forbidden', error: 'Staff Only' });
}

// Global Path Middleware
app.use((req, res, next) => {
    res.locals.path = req.path;
    next();
});

// --- 7. Cron Job ---
cron.schedule('0 0 * * *', async () => {
    const today = new Date();
    today.setHours(0,0,0,0);
    try {
        await Classroom.updateMany(
            { endDate: { $lt: today }, status: 'Available' },
            { $set: { status: 'Completed' } }
        );
        console.log('Expired classes updated to Completed status.');
    } catch (err) {
        console.error('Error updating expired classes:', err);
    }
});

// --- 8. Auth Routes (Login/Signup/Logout) ---
app.get('/login', (req, res) => res.render('login', { error: null }));

app.post('/login', authLimiter, async (req, res) => {
    try {
        const { username, password } = req.body;
        let user = await User.findOne({ username });
        let isStudent = false;

        if (!user) {
            user = await Student.findOne({ email: username });
            isStudent = true;
        }

        if (user && user.password && await bcrypt.compare(password, user.password)) {
            if (!isStudent && user.isActive === false) {
                return res.render('login', { 
                    error: 'သင်၏အကောင့်မှာ ယာယီပိတ်ထားခြင်း ခံရပါသည်။ အသေးစိတ်သိရှိလိုပါက Admin ထံ ဆက်သွယ်ပါ။' 
                });
            }
            req.session.isLoggedIn = true;
            req.session.user = { id: user._id, name: isStudent ? user.name : user.username, role: user.role };
            return user.role === 'Student' ? res.redirect('/my-profile') : res.redirect('/');
        } else {
            res.render('login', { error: 'Username သို့မဟုတ် Password မှားယွင်းနေပါသည်' });
        }
    } catch (err) {
        res.status(500).send("Login Error");
    }
});

app.get('/signup', (req, res) => res.render('signup', { error: null }));

app.post('/signup', authLimiter, async (req, res) => {
    try {
        const { username, password } = req.body;
        if (password.length < 8 || password.length > 15) {
            return res.render('signup', { error: 'Password သည် ၈ လုံးမှ ၁၅ လုံးအတွင်း ရှိရပါမည်။' });
        }
        const student = await Student.findOne({ email: username.trim() });
        if (!student) return res.render('signup', { error: 'ကျောင်းသားစာရင်းထဲတွင် ဤ Email ကို မတွေ့ပါ။' });
        if (student.hasAccount) return res.render('signup', { error: 'ဤ Email ဖြင့် အကောင့်ဖွင့်ပြီးသား ဖြစ်ပါသည်။' });

        student.password = await bcrypt.hash(password, 10);
        student.hasAccount = true;
        await student.save();
        res.redirect('/login');
    } catch (err) {
        res.render('signup', { error: 'အကောင့်ဖွင့်ရာတွင် အဆင်မပြေခဲ့ပါ' });
    }
});

app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/login');
});

// Forgot Password Request (1, 2, 3, 4)
// --- (၁) GET /forgot-password: Email ရိုက်ထည့်ရမည့် Page ကို ပြရန် ---
app.get('/forgot-password', (req, res) => {
    res.render('forgot-password', { error: null, success: null });
});

// --- (၂) POST /forgot-password: Email ကို စစ်ဆေးပြီး Reset Link ထုတ်ရန် ---
app.post('/forgot-password', async (req, res) => {
    try {
        const inputEmail = req.body.email.trim().toLowerCase();

        // Database ထဲမှာ စာလုံးအကြီးအသေးမရွေး ရှာမည်
        const student = await User.findOne({ 
            email: { $regex: new RegExp(`^${inputEmail}$`, 'i') } 
        });

        if (!student) {
            return res.render('forgot-password', { 
                error: "ဒီ Email နဲ့ အကောင့်မရှိပါဘူး။", 
                success: null 
            });
        }

        // Token ထုတ်ပြီး Database ထဲမှာ ခဏသိမ်းမည်
        const token = Math.random().toString(36).substring(2, 15);
        student.resetToken = token;
        student.tokenExpiry = Date.now() + 3600000; // ၁ နာရီအတွင်းပဲ သုံးရမည်
        await student.save();

        // Terminal တွင် Link ကို အရင်ကြည့်ရန် (Email ပို့စနစ် မထည့်ရသေးခင်)
        const resetLink = `http://localhost:3000/reset-password/${token}`;
        console.log("Password Reset Link:", resetLink); 

        res.render('forgot-password', { 
            error: null, 
            success: "Password reset link ကို ပို့လိုက်ပါပြီ။ Console ကို ကြည့်ပါ။" 
        });

    } catch (error) {
        console.error(error);
        res.status(500).send("Server Error");
    }
});

// --- (၃) GET /reset-password/:token: Password အသစ်ပြောင်းရမည့် Form ကို ပြရန် ---
app.get('/reset-password/:token', async (req, res) => {
    try {
        const student = await User.findOne({ 
            resetToken: req.params.token, 
            tokenExpiry: { $gt: Date.now() } // သက်တမ်းမကုန်သေးတာ စစ်မည်
        });

        if (!student) {
            return res.send("ဒီ Link က မမှန်ပါ သို့မဟုတ် သက်တမ်းကုန်သွားပါပြီ။");
        }

        // Form ဆီသို့ token ပါ ပို့ပေးလိုက်မည်
        res.render('reset-password', { token: req.params.token });
    } catch (error) {
        res.status(500).send("Server Error");
    }
});

// --- (၄) POST /reset-password: Database ထဲမှာ Password အသစ်ကို Update လုပ်ရန် ---
app.post('/reset-password', async (req, res) => {
    try {
        const { token, newPassword } = req.body;

        const student = await User.findOne({ 
            resetToken: token, 
            tokenExpiry: { $gt: Date.now() } 
        });

        if (!student) {
            return res.send("တစ်ခုခု မှားယွင်းနေပါသည်။");
        }

        // Password အသစ်ကို သိမ်းမည် (bcrypt သုံးထားလျှင် hash လုပ်ရန် မမေ့ပါနှင့်)
        student.password = newPassword; 
        
        // သုံးပြီးသား Token များကို ပြန်ဖျက်မည်
        student.resetToken = undefined;
        student.tokenExpiry = undefined;
        await student.save();

        res.send("Password ပြောင်းလဲခြင်း အောင်မြင်ပါသည်။ Login ပြန်ဝင်နိုင်ပါပြီ။");
    } catch (error) {
        res.status(500).send("Server Error");
    }
});


// --- 9. Dashboard & API Routes ---
app.get('/', checkAuth, async (req, res) => {
    if (req.user.role !== 'Admin') return res.redirect('/classrooms');

    try {
        // ၁။ ကျောင်းသားများဆီမှ ရရှိသော စုစုပေါင်းငွေ
        const revenueData = await Student.aggregate([{ $group: { _id: null, total: { $sum: "$paidAmount" } } }]);
        const totalRevenue = revenueData.length > 0 ? revenueData[0].total : 0;

        // ၂။ ထုတ်ယူထားသော စုစုပေါင်းငွေ
        const withdrawalData = await Transfer.aggregate([{ $group: { _id: null, total: { $sum: "$amount" } } }]);
        const totalWithdrawals = withdrawalData.length > 0 ? withdrawalData[0].total : 0;

        // ၃။ လက်ကျန်ငွေ (Total Balance)
        const currentBalance = totalRevenue - totalWithdrawals;

        const stats = {
            total: await Student.countDocuments(),
            active: await Student.countDocuments({ status: 'Active' }),
            completed: await Student.countDocuments({ status: 'Completed' }),
            pending: await Student.countDocuments({ status: 'Pending' }),
            currentBalance: currentBalance, // Dashboard ကတ်ပြားမှာ သုံးရန်
            totalWithdrawals: totalWithdrawals
        };

        // မှတ်တမ်းဟောင်းများကိုလည်း ဆွဲထုတ်ပါ (နောက်ဆုံး ၁၀ ခု)
        const transferHistory = await Transfer.find().sort({ date: -1 }).limit(10);

        res.render('dashboard', { stats, transferHistory });
    } catch (err) {
        console.error("Dashboard Error:", err);
        res.status(500).send("Dashboard Load Error");
    }
});

// --- All Transfer History Route ---
// --- All Transfer History Route (Combined Filter & Search) ---
app.get('/all-transfers', checkAuth, async (req, res) => {
    try {
        // 1. URL Query ကနေ filter parameters တွေကို ဖတ်မယ်
        const { search, year, month, day } = req.query;
        
        // 2. Database ထဲက data အကုန် ဆွဲထုတ်မယ် 
        // (မှတ်ချက်- model name ကို Transfer လို့ပဲ သုံးထားပါတယ်)
        let allHistory = await Transfer.find().lean(); 

        // 3. Server-side မှာ Filter စစ်ထုတ်မယ်
        let filteredHistory = allHistory.filter(item => {
            const d = new Date(item.date);
            
            // Search keyword ပါမပါ စစ်မယ် (withdrawnBy သို့မဟုတ် reason ထဲမှာ ရှာမယ်)
            const matchSearch = !search || 
                               (item.withdrawnBy && item.withdrawnBy.toLowerCase().includes(search.toLowerCase())) || 
                               (item.reason && item.reason.toLowerCase().includes(search.toLowerCase()));
            
            // Year, Month, Day ကို စစ်မယ်
            const matchYear = !year || d.getFullYear().toString() === year;
            const matchMonth = !month || d.getMonth().toString() === month;
            const matchDay = !day || d.getDate().toString() === day;

            return matchSearch && matchYear && matchMonth && matchDay;
        });

        // 4. ရက်စွဲအလိုက် အသစ်ဆုံးကို အပေါ်တင်ပြီး နောက်ဆုံး ၅၀ ခုပဲ ဖြတ်ယူမယ်
        const finalData = filteredHistory
            .sort((a, b) => new Date(b.date) - new Date(a.date))
            .slice(0, 50);

        // 5. View ဖိုင်ဆီကို data အကုန် ပို့ပေးမယ်
        res.render('all-transfers', { 
            history: finalData, 
            user: req.user,
            query: req.query // ရှာထားတဲ့ value တွေကို input box ထဲမှာ ပြန်ပြဖို့
        });

    } catch (err) {
        console.error("Error fetching transfer history:", err);
        res.status(500).send("Internal Server Error");
    }
});

app.get('/api/enrollment-data', checkAuth, async (req, res) => {
    try {
        const selectedYear = req.query.year ? parseInt(req.query.year) : new Date().getFullYear();
        const enrollmentStats = await Student.aggregate([
            { $match: { enrolledDate: { $gte: new Date(`${selectedYear}-01-01`), $lte: new Date(`${selectedYear}-12-31`) } } },
            { $group: { _id: { $month: "$enrolledDate" }, count: { $sum: 1 } } },
            { $sort: { "_id": 1 } }
        ]);
        const monthlyCounts = new Array(12).fill(0);
        enrollmentStats.forEach(stat => { monthlyCounts[stat._id - 1] = stat.count; });
        res.json({ success: true, data: monthlyCounts, year: selectedYear });
    } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// --- 10. Account Management (Admin Only) ---
app.get('/accounts', checkAuth, isAdmin, async (req, res) => {
    try {
        const accounts = await User.find().sort({ createdAt: -1 });
        res.render('accounts-list', { accounts });
    } catch (err) { res.status(500).send("Error fetching accounts"); }
});

app.post('/create-account', checkAuth, isAdmin, async (req, res) => {
    try {
        const { fullName, username, password, role } = req.body;
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = new User({
            fullName, username, role,
            password: hashedPassword,
            profilePic: '/profile/default-admin.png'
        });
        await newUser.save();
        res.redirect('/accounts');
    } catch (err) { res.status(500).send("Database Error"); }
});

app.post('/edit-account/:id', checkAuth, isAdmin, async (req, res) => {
    try {
        const { fullName, username, role, newPassword } = req.body;
        const updateData = { fullName, username, role };
        if (newPassword && newPassword.trim() !== "") {
            updateData.password = await bcrypt.hash(newPassword, 10);
        }
        await User.findByIdAndUpdate(req.params.id, updateData);
        res.redirect('/accounts');
    } catch (err) { res.status(500).send("Update Error"); }
});

app.post('/update-account-status/:id', checkAuth, isAdmin, async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.params.id, { isActive: req.body.isActive });
        res.status(200).json({ message: 'Status updated successfully' });
    } catch (err) { res.status(500).json({ error: 'Internal Server Error' }); }
});

app.get('/delete-account/:id', checkAuth, isAdmin, async (req, res) => {
    if (req.params.id == req.user._id) return res.send("<script>alert('မိမိအကောင့်ကိုယ်တိုင် ဖျက်၍မရပါ'); window.location.href='/accounts';</script>");
    await User.findByIdAndDelete(req.params.id);
    res.redirect('/accounts');
});

// --- 11. Student Management ---
// app.get('/students', checkAuth, async (req, res) => {
//     try {
//         let query = req.query.filter === 'pending' ? { $expr: { $gt: ["$courseFee", "$paidAmount"] } } : {};
//         const students = await Student.find(query).sort({ enrolledDate: -1 });
//         res.render('students', { title: 'Students List', students, filter: req.query.filter });
//     } catch (err) { res.redirect('/'); }
// });

app.get('/students', checkAuth, async (req, res) => {
    try {
        const { search } = req.query;
        // let query = {};
        let query = req.query.filter === 'pending' ? { $expr: { $gt: ["$courseFee", "$paidAmount"] } } : {};

        // Search parameter ပါလာရင် Database ထဲမှာ ID သို့မဟုတ် Name နဲ့ ရှာမယ်
        if (search) {
            query = {
                $or: [
                    { studentId: { $regex: search, $options: 'i' } },
                    { name: { $regex: search, $options: 'i' } }
                ]
            };
        }

        // အသစ်ဆုံး ၅၀ ယောက်ကိုပဲ ဆွဲထုတ်မယ်
        const students = await Student.find(query)
            .sort({ createdAt: -1 })
            .limit(15)
            .lean();

        res.render('students', { 
            students, 
            user: req.user,
            searchQuery: search || '' 
        });
    } catch (err) {
        res.status(500).send("Error fetching students");
    }
});

app.get('/register', checkAuth, async (req, res) => {
    const classrooms = await Classroom.find().lean();
    const roomsWithStats = await Promise.all(classrooms.map(async (room) => {
        const currentStudents = await Student.countDocuments({ classroomId: room._id });
        return { ...room, currentStudents };
    }));
    res.render('register', { title: 'Student Registration', rooms: roomsWithStats });
});

app.post('/add-student', checkAuth, upload.single('photo'), async (req, res) => {
    try {
        const classroom = await Classroom.findById(req.body.classroomId);
        const currentCount = await Student.countDocuments({ classroomId: req.body.classroomId });
        if (currentCount >= classroom.capacity) return res.send("<script>alert('Error: အခန်းပြည့်သွားပါပြီ'); window.location.href='/register';</script>");

        const lastStudent = await Student.findOne().sort({ studentId: -1 });
        let nextNumber = (lastStudent && lastStudent.studentId) ? parseInt(lastStudent.studentId.split('-')[1].slice(-3)) + 1 : 1;
        const autoId = `STU-${new Date().getFullYear()}${String(nextNumber).padStart(3, '0')}`;

        const student = new Student({
            ...req.body,
            studentId: autoId,
            photo: req.file ? `/uploads/${req.file.filename}` : '/uploads/default.png',
            createdBy: req.user.username || 'Admin'
        });
        await student.save();
        io.emit('new-student', student);
        res.redirect('/students');
    } catch (err) { res.status(500).send("Registration Error"); }
});

app.get('/edit/:id', checkAuth, async (req, res) => {
    const student = await Student.findById(req.params.id);
    const classrooms = await Classroom.find();
    res.render('edit', { student, classrooms });
});

app.post('/edit/:id', checkAuth, upload.single('photo'), async (req, res) => {
    try {
        const student = await Student.findById(req.params.id);
        
        // --- ဒီနေရာမှာ ပြောင်းလဲမယ့် field အားလုံးကို ထည့်ပေးရပါမယ် ---
        const { 
            name, email, phone, course, courseFee, paidAmount, 
            classroomId, newPassword, status, age, gender, nrc 
        } = req.body;

        let updateData = { 
            name, email, phone, course, courseFee, paidAmount, 
            classroomId, status, age, gender, nrc  // <--- status ပါဝင်ရပါမယ်
        };

        if (req.file) {
            if (student.photo && student.photo !== '/uploads/default.png') {
                const oldPath = path.join(__dirname, 'public', student.photo);
                if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
            }
            updateData.photo = `/uploads/${req.file.filename}`;
        }

        if (newPassword && newPassword.trim() !== "") {
            updateData.password = await bcrypt.hash(newPassword, 10);
        }

        await Student.findByIdAndUpdate(req.params.id, updateData);
        res.redirect('/students');
    } catch (err) { 
        console.error(err);
        res.status(500).send("Update Error"); 
    }
});

app.get('/delete/:id', checkAuth, async (req, res) => {
    try {
        const student = await Student.findById(req.params.id);
        if (student.photo && student.photo !== '/uploads/default.png') {
            const photoPath = path.join(__dirname, 'public', student.photo);
            if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
        }
        await Student.findByIdAndDelete(req.params.id);
        res.redirect('/students');
    } catch (err) { res.redirect('/students'); }
});

// --- 12. Classroom Management ---
app.get('/classrooms', checkAuth, async (req, res) => {
    try {
        let filter = { status: { $ne: 'Completed' } };
        if (req.user.role === 'Trainer') filter.trainer = req.user.fullName || req.user.username;
        
        const trainers = await User.find({ role: 'Trainer' }).lean();
        const rooms = await Classroom.find(filter).lean();
        const roomsWithStats = await Promise.all(rooms.map(async (room) => {
            const currentCount = await Student.countDocuments({ classroomId: room._id });
            return { ...room, currentStudents: currentCount, status: currentCount >= room.capacity ? 'Disable' : 'Available' };
        }));
        res.render('classrooms', { rooms: roomsWithStats, trainers, user: req.user });
    } catch (err) { res.status(500).send("Classroom Load Error"); }
});

// --- Add New Room
app.post('/add-room', checkAuth, isAdmin, async (req, res) => {
    try {
        const newRoom = new Classroom({ 
            ...req.body, 
            status: 'Available' 
        });
        await newRoom.save();
        res.redirect('/classrooms');
    } catch (err) {
        console.error("Add Room Error:", err);
        res.status(500).send("Creating error, try again.");
    }
});

// --- Edit Room Page (Get) ---
app.get('/edit-room/:id', checkAuth, isAdmin, async (req, res) => {
    try {
        const room = await Classroom.findById(req.params.id);
        const trainers = await User.find({ role: 'Trainer' }).lean();
        res.render('edit-room', { room, trainers });
    } catch (err) {
        res.status(500).send("Error loading edit page");
    }
});

// --- Update Room Data (Post) ---
app.post('/edit-room/:id', checkAuth, isAdmin, async (req, res) => {
    try {
        const { roomName, trainer, capacity, startDate, endDate, status } = req.body;
        await Classroom.findByIdAndUpdate(req.params.id, {
            roomName, trainer, capacity, startDate, endDate, status
        });
        res.redirect('/classrooms');
    } catch (err) {
        res.status(500).send("Error updating room");
    }
});

// --- Delete Room ---
app.get('/delete-room/:id', checkAuth, isAdmin, async (req, res) => {
    try {
        // အခန်းထဲမှာ ကျောင်းသားရှိမရှိ အရင်စစ်တာ ပိုစိတ်ချရပါတယ်
        const studentCount = await Student.countDocuments({ classroomId: req.params.id });
        if (studentCount > 0) {
            return res.send("<script>alert('ဤအခန်းထဲတွင် ကျောင်းသားများ ရှိနေသေးသဖြင့် ဖျက်၍မရပါ'); window.location.href='/classrooms';</script>");
        }
        await Classroom.findByIdAndDelete(req.params.id);
        res.redirect('/classrooms');
    } catch (err) {
        res.redirect('/classrooms');
    }
});

app.get('/class-students/:classId', checkAuth, async (req, res) => {
    const room = await Classroom.findById(req.params.classId);
    const students = await Student.find({ classroomId: req.params.classId });
    res.render('class-details', { room, students });
});


// --- 12b. User Profile Page ---
app.get('/profile', checkAuth, (req, res) => {
    // profile.ejs ဖိုင်ရှိရပါမယ် (မရှိရင် error တက်တတ်လို့ပါ)
    res.render('profile', { user: req.user });
});

// --- 12c. Profile Settings Page ---
app.get('/profile-settings', checkAuth, (req, res) => {
    res.render('profile-settings', { user: req.user });
});

// --- 12d Update Profile (Admin/Staff/Trainer) ---
app.post('/update-profile', checkAuth, upload.single('profilePic'), async (req, res) => {
    try {
        const { fullName, username, currentPassword, newPassword } = req.body;
        const user = await User.findById(req.user._id);

        let updateData = { fullName, username };

        // Password ပြောင်းချင်ရင်
        if (newPassword && newPassword.trim() !== "") {
            const isMatch = await bcrypt.compare(currentPassword, user.password);
            if (!isMatch) return res.render('profile-settings', { user: req.user, error: 'လက်ရှိစကားဝှက် မှားယွင်းနေပါသည်' });
            updateData.password = await bcrypt.hash(newPassword, 10);
        }

        // ဓာတ်ပုံအသစ်တင်ရင်
        if (req.file) {
            updateData.profilePic = `/uploads/${req.file.filename}`;
        }

        await User.findByIdAndUpdate(req.user._id, updateData);
        res.redirect('/profile');
    } catch (err) {
        res.status(500).send("Profile Update Error");
    }
});

// --- 13. Completed Classes List ---
app.get('/completed-classes', checkAuth, async (req, res) => {
    try {
        const rooms = await Classroom.find({ status: 'Completed' }).lean();
        const roomsWithStats = await Promise.all(rooms.map(async (room) => {
            const currentStudents = await Student.countDocuments({ classroomId: room._id });
            return { ...room, currentStudents };
        }));
        res.render('completed-classes', { rooms: roomsWithStats });
    } catch (err) { 
        res.status(500).send("Error loading completed classes"); 
    }
});

// --- 14. Refresh Classes Status (Admin only or Staff) ---
app.post('/admin/refresh-classes', checkAuth, async (req, res) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    try {
        await Classroom.updateMany(
            { endDate: { $lt: today }, status: { $in: ['Available', 'Disable'] } },
            { $set: { status: 'Completed' } }
        );
        res.redirect('/classrooms');
    } catch (err) { 
        res.status(500).send("Update Error"); 
    }
});

// --- 15. Reports & Profiles ---
app.get('/reports', checkAuth, isAdmin, async (req, res) => {
    try {
        let { month } = req.query;
        if (!month) month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
        const [year, mon] = month.split('-');
        const startDate = new Date(year, mon - 1, 1);
        const endDate = new Date(year, mon, 0, 23, 59, 59);

        const students = await Student.find({
            $or: [{ createdAt: { $gte: startDate, $lte: endDate } }, { enrolledDate: { $gte: startDate, $lte: endDate } }]
        });

        let totalReceived = 0, totalCredit = 0;
        students.forEach(s => {
            totalReceived += s.paidAmount || 0;
            totalCredit += (s.courseFee - s.paidAmount) || 0;
        });
        res.render('reports', { students, totalReceived, totalCredit, selectedMonth: month, title: 'Fee Reports' });
    } catch (err) { res.status(500).send("Server Error"); }
});

app.get('/my-profile', checkAuth, (req, res) => {
    res.render('my-profile', { student: req.user.role === 'Student' ? req.user : null, user: req.user });
});

app.get('/profile-settings', checkAuth, (req, res) => res.render('profile-settings', { user: req.user }));

app.get('/print-voucher/:id', checkAuth, async (req, res) => {
    const student = await Student.findById(req.params.id);
    res.render('receipt', { student });
});

// --- 16. Balance Transfer/Withdrawal Route ---
app.post('/transfer-balance', checkAuth, isAdmin, async (req, res) => {
    try {
        const { amount, reason } = req.body;
        
        // လက်ရှိ Revenue နဲ့ Withdrawal ကို တွက်ချက်ပြီး Balance စစ်ဆေးခြင်း
        const rev = await Student.aggregate([{ $group: { _id: null, total: { $sum: "$paidAmount" } } }]);
        const wit = await Transfer.aggregate([{ $group: { _id: null, total: { $sum: "$amount" } } }]);
        const balance = (rev[0]?.total || 0) - (wit[0]?.total || 0);

        if (parseInt(amount) > balance) {
            return res.send("<script>alert('လက်ကျန်ငွေထက် ပိုထုတ်၍ မရပါ'); window.history.back();</script>");
        }

        const newTransfer = new Transfer({
            amount: parseInt(amount),
            withdrawnBy: req.user.username || req.user.fullName,
            reason: reason || 'Owner Withdrawal',
            remainingBalance: balance - parseInt(amount)
        });

        await newTransfer.save();
        res.redirect('/');
    } catch (err) {
        res.status(500).send("Transfer Error");
    }
});

// --- Server Start ---
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server started on http://localhost:${PORT}`));