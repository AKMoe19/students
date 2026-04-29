const mongoose = require('mongoose');

const transferSchema = new mongoose.Schema({
    amount: { type: Number, required: true },
    withdrawnBy: { type: String, required: true }, // သိမ်းသွားသူအမည်
    reason: { type: String, default: 'Owner Withdrawal' }, // အကြောင်းပြချက်
    date: { type: Date, default: Date.now },
    remainingBalance: { type: Number } // ထုတ်ပြီးနောက် ကျန်ငွေ
});

module.exports = mongoose.model('Transfer', transferSchema);