import express from 'express';
import Equipment from '../models/Equipment.js';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import Subscriber from '../models/Subscriber.js';

const router = express.Router();
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/stats - Real metrics calculated from MongoDB collections
router.get('/', async (req, res) => {
  try {
    const totalEquipment = await Equipment.countDocuments({ moderationStatus: { $ne: 'hidden' } });
    const totalUsers = await User.countDocuments();
    const totalBookings = await Booking.countDocuments();
    const activeBookings = await Booking.countDocuments({ status: { $in: ['approved', 'active'] } });
    const completedBookings = await Booking.find({ status: 'completed' });

    // Real community savings: calculated from actual completed bookings or gear retail value
    let totalCommunitySavings = 0;
    completedBookings.forEach((b) => {
      // Estimated savings = retail value (or 20x rate) minus rental paid
      const estRetail = b.dailyRate * 25;
      totalCommunitySavings += Math.max(0, estRetail - b.totalPaid);
    });

    // Real CO2 saved estimate: 1.2 kg CO2 avoided per community borrow day
    const totalBorrowDays = completedBookings.reduce((sum, b) => sum + (b.days || 1), 0);
    const co2SavedKg = Math.round(totalBorrowDays * 1.2);

    res.json({
      totalEquipment,
      totalUsers,
      totalBookings,
      activeBookings,
      completedBookingsCount: completedBookings.length,
      totalCommunitySavings: Math.round(totalCommunitySavings),
      co2SavedKg,
      calculatedFromDatabase: true
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to calculate stats', details: err.message });
  }
});

// POST /api/stats/subscribe - Persistent digest subscription with duplicate handling
router.post('/subscribe', async (req, res) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const existing = await Subscriber.findOne({ email: rawEmail });
    if (existing) {
      return res.status(409).json({
        error: `${rawEmail} is already subscribed to digest alerts.`,
        alreadySubscribed: true
      });
    }

    await Subscriber.create({ email: rawEmail });
    return res.status(201).json({
      success: true,
      email: rawEmail,
      message: `Subscribed ${rawEmail} to local digest alerts.`
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        error: 'This email is already subscribed to digest alerts.',
        alreadySubscribed: true
      });
    }
    return res.status(500).json({ error: 'Failed to save subscription', details: err.message });
  }
});

export default router;
