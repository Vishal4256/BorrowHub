import express from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Equipment from '../models/Equipment.js';
import Booking from '../models/Booking.js';
import Message from '../models/Message.js';
import Subscriber from '../models/Subscriber.js';
import { protect, adminOnly } from '../middleware/auth.js';

const router = express.Router();

// All admin routes strictly enforce valid JWT + admin role
router.use(protect, adminOnly);

const ALLOWED_TRUST_TIERS = ['Community Member', 'Verified Member', 'Suspended'];

// GET /api/admin/overview - Real platform analytics and recent records
router.get('/overview', async (req, res) => {
  try {
    const [
      totalUsers,
      borrowerCount,
      lenderCount,
      adminCount,
      totalEquipment,
      availableEquipment,
      totalBookings,
      pendingBookings,
      activeBookings,
      completedBookings,
      totalMessages,
      totalSubscribers,
      recentUsers,
      recentEquipment,
      recentBookings
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'borrower' }),
      User.countDocuments({ role: 'lender' }),
      User.countDocuments({ role: 'admin' }),
      Equipment.countDocuments(),
      Equipment.countDocuments({ isAvailable: true }),
      Booking.countDocuments(),
      Booking.countDocuments({ status: 'pending' }),
      Booking.countDocuments({ status: { $in: ['approved', 'active'] } }),
      Booking.countDocuments({ status: 'completed' }),
      Message.countDocuments(),
      Subscriber.countDocuments(),
      User.find().select('-password -preferredLocation').sort({ createdAt: -1 }).limit(25),
      Equipment.find()
        .populate('lender', 'name email role trustTier')
        .sort({ createdAt: -1 })
        .limit(25),
      Booking.find()
        .populate('borrower', 'name email')
        .populate('lender', 'name email')
        .populate('equipment', 'title category')
        .sort({ createdAt: -1 })
        .limit(25)
    ]);

    res.json({
      stats: {
        users: {
          total: totalUsers,
          borrowers: borrowerCount,
          lenders: lenderCount,
          admins: adminCount
        },
        equipment: {
          total: totalEquipment,
          available: availableEquipment,
          unavailable: Math.max(0, totalEquipment - availableEquipment)
        },
        bookings: {
          total: totalBookings,
          pending: pendingBookings,
          activeOrApproved: activeBookings,
          completed: completedBookings
        },
        totalMessages,
        totalSubscribers
      },
      users: recentUsers,
      equipment: recentEquipment,
      bookings: recentBookings
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load admin overview', details: err.message });
  }
});

// PATCH /api/admin/users/:id/moderation - Update user trustTier or suspension status
router.patch('/users/:id/moderation', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID format.' });
    }

    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ error: 'Administrators cannot moderate their own account.' });
    }

    const { trustTier } = req.body;
    if (!trustTier || !ALLOWED_TRUST_TIERS.includes(trustTier)) {
      return res.status(400).json({
        error: `Invalid trustTier. Allowed values: ${ALLOWED_TRUST_TIERS.join(', ')}`
      });
    }

    const updated = await User.findByIdAndUpdate(
      req.params.id,
      { trustTier },
      { new: true }
    ).select('-password -preferredLocation');

    if (!updated) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ success: true, user: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user moderation status', details: err.message });
  }
});

// PATCH /api/admin/equipment/:id/availability - Moderate listing visibility
router.patch('/equipment/:id/availability', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid equipment ID format.' });
    }

    if (typeof req.body?.isAvailable !== 'boolean') {
      return res.status(400).json({ error: 'isAvailable boolean flag is required.' });
    }

    const updated = await Equipment.findByIdAndUpdate(
      req.params.id,
      { isAvailable: req.body.isAvailable },
      { new: true }
    ).populate('lender', 'name email role trustTier');

    if (!updated) {
      return res.status(404).json({ error: 'Equipment listing not found.' });
    }

    res.json({ success: true, equipment: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to moderate equipment listing', details: err.message });
  }
});

export default router;
