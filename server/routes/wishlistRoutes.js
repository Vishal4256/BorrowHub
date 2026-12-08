import express from 'express';
import mongoose from 'mongoose';
import Equipment from '../models/Equipment.js';
import Wishlist from '../models/Wishlist.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();
const MAX_LIMIT = 50;

function parsePagination(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 12 : Number(query.limit);

  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return { valid: false };
  }
  return { valid: true, page, limit };
}

function validateEquipmentId(id, res) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({ error: 'Invalid equipment ID format.' });
    return false;
  }
  return true;
}

router.get('/', protect, async (req, res) => {
  try {
    const pagination = parsePagination(req.query);
    if (!pagination.valid) {
      return res.status(400).json({
        error: `Pagination parameters must be positive integers; limit cannot exceed ${MAX_LIMIT}.`
      });
    }

    const userFilter = { user: req.user._id };
    const allSavedIds = await Wishlist.distinct('equipment', userFilter);
    const existingEquipmentIds = await Equipment.distinct('_id', { _id: { $in: allSavedIds } });
    const existingIds = new Set(existingEquipmentIds.map(String));
    const activeEquipmentIds = allSavedIds.filter((id) => existingIds.has(String(id)));

    const skip = (pagination.page - 1) * pagination.limit;
    const entries = activeEquipmentIds.length > 0
      ? await Wishlist.find({ ...userFilter, equipment: { $in: activeEquipmentIds } })
        .populate('equipment')
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(pagination.limit)
      : [];

    const items = entries
      .filter((entry) => entry.equipment)
      .map((entry) => ({
        _id: entry._id,
        createdAt: entry.createdAt,
        equipment: entry.equipment
      }));
    const savedIds = activeEquipmentIds.map(String);
    const total = activeEquipmentIds.length;

    res.json({
      items,
      savedIds,
      pagination: {
        total,
        page: pagination.page,
        limit: pagination.limit,
        totalPages: Math.ceil(total / pagination.limit) || 1,
        hasNextPage: pagination.page * pagination.limit < total,
        hasPrevPage: pagination.page > 1
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve wishlist', details: err.message });
  }
});

router.get('/status/:equipmentId', protect, async (req, res) => {
  if (!validateEquipmentId(req.params.equipmentId, res)) return;

  try {
    const equipment = await Equipment.exists({ _id: req.params.equipmentId });
    if (!equipment) {
      return res.status(404).json({ error: 'Equipment listing not found.' });
    }

    const saved = await Wishlist.exists({
      user: req.user._id,
      equipment: req.params.equipmentId
    });
    res.json({ success: true, saved: Boolean(saved) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve wishlist status', details: err.message });
  }
});

router.post('/:equipmentId', protect, async (req, res) => {
  if (!validateEquipmentId(req.params.equipmentId, res)) return;

  try {
    const equipment = await Equipment.exists({ _id: req.params.equipmentId });
    if (!equipment) {
      return res.status(404).json({ error: 'Equipment listing not found.' });
    }

    let entry;
    try {
      entry = await Wishlist.findOneAndUpdate(
        { user: req.user._id, equipment: req.params.equipmentId },
        { $setOnInsert: { user: req.user._id, equipment: req.params.equipmentId } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      ).populate('equipment');
    } catch (err) {
      if (err.code !== 11000) throw err;
      entry = await Wishlist.findOne({
        user: req.user._id,
        equipment: req.params.equipmentId
      }).populate('equipment');
    }

    res.json({
      success: true,
      item: {
        _id: entry._id,
        createdAt: entry.createdAt,
        equipment: entry.equipment
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save equipment to wishlist', details: err.message });
  }
});

router.delete('/:equipmentId', protect, async (req, res) => {
  if (!validateEquipmentId(req.params.equipmentId, res)) return;

  try {
    await Wishlist.deleteOne({
      user: req.user._id,
      equipment: req.params.equipmentId
    });
    res.json({ success: true, saved: false });
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove equipment from wishlist', details: err.message });
  }
});

export default router;
