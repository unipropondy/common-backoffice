const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const { sql, poolPromise, dbContext, getPool } = require("../db");

// Configure Multer with memoryStorage (no temp files left on disk)
const uploadPromo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // 15 MB max
});

/**
 * Validate actual image bytes (magic numbers) for JPEG, PNG, and WebP.
 * Returns the detected MIME type or null if unsupported/corrupt.
 */
const detectImageMimeType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: RIFF....WEBP
  if (
    buffer.slice(0, 4).toString("ascii") === "RIFF" &&
    buffer.slice(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
};

// Helper to get active pool
const getActivePool = async (req) => {
  const activeDb =
    req.headers["x-db-name"] ||
    req.headers["X-Db-Name"] ||
    req.query?.dbName ||
    req.body?.dbName ||
    dbContext.getStore();
  if (activeDb) {
    return await getPool(activeDb);
  }
  return await poolPromise;
};

/* ------------------- GET PROMOTION IMAGE ------------------- */
router.get("/image/:promotionId", async (req, res) => {
  try {
    const promotionId = parseInt(req.params.promotionId, 10);
    if (isNaN(promotionId)) {
      return res.status(400).json({ message: "Invalid promotion ID", ImageData: null });
    }

    const pool = await getActivePool(req);
    const result = await pool
      .request()
      .input("PromotionId", sql.Int, promotionId)
      .query(`
        SELECT I.ImageData
        FROM PromotionMaster P
        INNER JOIN ImageList I ON P.PromotionImageId = I.ImageId
        WHERE P.PromotionId = @PromotionId
          AND P.PromotionImageId IS NOT NULL
      `);

    if (result.recordset.length > 0 && result.recordset[0].ImageData) {
      const buf = result.recordset[0].ImageData;
      const mimeType = detectImageMimeType(buf) || "image/jpeg";
      const base64 = `data:${mimeType};base64,${buf.toString("base64")}`;
      return res.json({ ImageData: base64 });
    }

    return res.status(404).json({ message: "Image not found", ImageData: null });
  } catch (err) {
    console.error("Error fetching promotion image:", err.message);
    return res.status(500).json({ message: "Failed to fetch promotion image", ImageData: null });
  }
});

/* ------------------- GET ALL PROMOTIONS ------------------- */
router.get("/", async (req, res) => {
  try {
    const pool = await getActivePool(req);
    const result = await pool.request().query(`
      SELECT 
        PromotionId,
        PromotionName,
        PromotionType,
        Description,
        PromotionAmount,
        MinPurchaseAmount,
        DiscountValue,
        CONVERT(varchar(10), StartDate, 120) AS StartDate,
        CONVERT(varchar(10), EndDate, 120) AS EndDate,
        CONVERT(varchar(8), StartTime, 108) AS StartTime,
        CONVERT(varchar(8), EndTime, 108) AS EndTime,
        Status,
        CreatedOn,
        PromotionImageUrl,
        PromotionImageId
      FROM PromotionMaster
      ORDER BY PromotionId DESC
    `);

    res.json(result.recordset);
  } catch (err) {
    console.error("Error fetching PromotionMaster:", err);
    res.status(500).json({ message: "Failed to fetch promotions", error: err.message });
  }
});

/* ------------------- GET SINGLE PROMOTION ------------------- */
router.get("/:id", async (req, res) => {
  try {
    const pool = await getActivePool(req);
    const result = await pool
      .request()
      .input("PromotionId", sql.Int, req.params.id)
      .query(`
        SELECT 
          PromotionId,
          PromotionName,
          PromotionType,
          Description,
          PromotionAmount,
          MinPurchaseAmount,
          DiscountValue,
          CONVERT(varchar(10), StartDate, 120) AS StartDate,
          CONVERT(varchar(10), EndDate, 120) AS EndDate,
          CONVERT(varchar(8), StartTime, 108) AS StartTime,
          CONVERT(varchar(8), EndTime, 108) AS EndTime,
          Status,
          CreatedOn,
          PromotionImageUrl,
          PromotionImageId
        FROM PromotionMaster
        WHERE PromotionId = @PromotionId
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({ message: "Promotion not found" });
    }

    res.json(result.recordset[0]);
  } catch (err) {
    console.error("Error fetching single promotion:", err);
    res.status(500).json({ message: "Failed to fetch promotion", error: err.message });
  }
});

/* ------------------- CREATE PROMOTION ------------------- */
router.post("/", uploadPromo.single("image"), async (req, res) => {
  let transaction;
  try {
    const {
      PromotionName,
      PromotionType,
      Description,
      PromotionAmount,
      MinPurchaseAmount,
      DiscountValue,
      StartDate,
      EndDate,
      StartTime,
      EndTime,
      Status,
      PromotionImageUrl
    } = req.body;

    if (!PromotionName || !PromotionType || !StartDate || !EndDate) {
      return res.status(400).json({ message: "Promotion Name, Type, Start Date and End Date are required" });
    }

    let imageId = null;
    if (req.file) {
      const mimeType = detectImageMimeType(req.file.buffer);
      if (!mimeType) {
        return res.status(400).json({
          message: "Invalid or unsupported image format. Only JPEG, PNG, and WebP are allowed."
        });
      }
      imageId = uuidv4();
    }

    const pool = await getActivePool(req);
    transaction = new sql.Transaction(pool);
    await transaction.begin();

    if (req.file && imageId) {
      const safeName = path.basename(req.file.originalname || "promotion.jpg").slice(0, 100);
      await new sql.Request(transaction)
        .input("ImageId", sql.UniqueIdentifier, imageId)
        .input("ImageName", sql.VarChar(100), safeName)
        .input("ImageData", sql.VarBinary(sql.MAX), req.file.buffer)
        .query(`
          INSERT INTO dbo.ImageList (ImageId, ImageName, ImageData)
          VALUES (@ImageId, @ImageName, @ImageData)
        `);
    }

    const isActive = Status === true || Status === "true" || Status === 1 || Status === "1" || Status === undefined ? 1 : 0;

    const result = await new sql.Request(transaction)
      .input("PromotionName", sql.NVarChar(150), PromotionName.trim())
      .input("PromotionType", sql.NVarChar(50), PromotionType.trim())
      .input("Description", sql.NVarChar(500), Description || null)
      .input("PromotionAmount", sql.Decimal(18, 2), PromotionAmount !== undefined && PromotionAmount !== "" && PromotionAmount !== null ? parseFloat(PromotionAmount) : null)
      .input("MinPurchaseAmount", sql.Decimal(18, 2), MinPurchaseAmount !== undefined && MinPurchaseAmount !== "" && MinPurchaseAmount !== null ? parseFloat(MinPurchaseAmount) : null)
      .input("DiscountValue", sql.Decimal(18, 2), DiscountValue !== undefined && DiscountValue !== "" && DiscountValue !== null ? parseFloat(DiscountValue) : null)
      .input("StartDate", sql.Date, StartDate)
      .input("EndDate", sql.Date, EndDate)
      .input("StartTime", sql.VarChar(8), StartTime || null)
      .input("EndTime", sql.VarChar(8), EndTime || null)
      .input("Status", sql.Bit, isActive)
      .input("PromotionImageUrl", sql.NVarChar(500), PromotionImageUrl || null)
      .input("PromotionImageId", sql.UniqueIdentifier, imageId)
      .query(`
        INSERT INTO PromotionMaster (
          PromotionName,
          PromotionType,
          Description,
          PromotionAmount,
          MinPurchaseAmount,
          DiscountValue,
          StartDate,
          EndDate,
          StartTime,
          EndTime,
          Status,
          CreatedOn,
          PromotionImageUrl,
          PromotionImageId
        )
        OUTPUT INSERTED.PromotionId
        VALUES (
          @PromotionName,
          @PromotionType,
          @Description,
          @PromotionAmount,
          @MinPurchaseAmount,
          @DiscountValue,
          @StartDate,
          @EndDate,
          @StartTime,
          @EndTime,
          @Status,
          GETDATE(),
          @PromotionImageUrl,
          @PromotionImageId
        )
      `);

    await transaction.commit();

    res.status(201).json({
      message: "Promotion created successfully",
      PromotionId: result.recordset[0]?.PromotionId,
      PromotionImageId: imageId
    });
  } catch (err) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rbErr) {
        console.error("Rollback error:", rbErr.message);
      }
    }
    console.error("Error creating promotion:", err.message);
    res.status(500).json({ message: "Failed to create promotion" });
  }
});

/* ------------------- UPDATE PROMOTION ------------------- */
router.put("/:id", uploadPromo.single("image"), async (req, res) => {
  let transaction;
  try {
    const promotionId = parseInt(req.params.id, 10);
    const {
      PromotionName,
      PromotionType,
      Description,
      PromotionAmount,
      MinPurchaseAmount,
      DiscountValue,
      StartDate,
      EndDate,
      StartTime,
      EndTime,
      Status,
      PromotionImageUrl,
      clearImage
    } = req.body;

    if (!PromotionName || !PromotionType || !StartDate || !EndDate) {
      return res.status(400).json({ message: "Promotion Name, Type, Start Date and End Date are required" });
    }

    let newImageId = null;
    if (req.file) {
      const mimeType = detectImageMimeType(req.file.buffer);
      if (!mimeType) {
        return res.status(400).json({
          message: "Invalid or unsupported image format. Only JPEG, PNG, and WebP are allowed."
        });
      }
      newImageId = uuidv4();
    }

    const shouldClearImage = clearImage === true || clearImage === "true" || clearImage === "1";

    const pool = await getActivePool(req);
    transaction = new sql.Transaction(pool);
    await transaction.begin();

    if (req.file && newImageId) {
      const safeName = path.basename(req.file.originalname || "promotion.jpg").slice(0, 100);
      await new sql.Request(transaction)
        .input("ImageId", sql.UniqueIdentifier, newImageId)
        .input("ImageName", sql.VarChar(100), safeName)
        .input("ImageData", sql.VarBinary(sql.MAX), req.file.buffer)
        .query(`
          INSERT INTO dbo.ImageList (ImageId, ImageName, ImageData)
          VALUES (@ImageId, @ImageName, @ImageData)
        `);
    }

    const isActive = Status === true || Status === "true" || Status === 1 || Status === "1" || Status === undefined ? 1 : 0;

    let imageIdUpdateClause = "PromotionImageId = COALESCE(@PromotionImageId, PromotionImageId)";
    if (shouldClearImage && !newImageId) {
      imageIdUpdateClause = "PromotionImageId = NULL";
    }

    await new sql.Request(transaction)
      .input("PromotionId", sql.Int, promotionId)
      .input("PromotionName", sql.NVarChar(150), PromotionName.trim())
      .input("PromotionType", sql.NVarChar(50), PromotionType.trim())
      .input("Description", sql.NVarChar(500), Description || null)
      .input("PromotionAmount", sql.Decimal(18, 2), PromotionAmount !== undefined && PromotionAmount !== "" && PromotionAmount !== null ? parseFloat(PromotionAmount) : null)
      .input("MinPurchaseAmount", sql.Decimal(18, 2), MinPurchaseAmount !== undefined && MinPurchaseAmount !== "" && MinPurchaseAmount !== null ? parseFloat(MinPurchaseAmount) : null)
      .input("DiscountValue", sql.Decimal(18, 2), DiscountValue !== undefined && DiscountValue !== "" && DiscountValue !== null ? parseFloat(DiscountValue) : null)
      .input("StartDate", sql.Date, StartDate)
      .input("EndDate", sql.Date, EndDate)
      .input("StartTime", sql.VarChar(8), StartTime || null)
      .input("EndTime", sql.VarChar(8), EndTime || null)
      .input("Status", sql.Bit, isActive)
      .input("PromotionImageUrl", sql.NVarChar(500), PromotionImageUrl || null)
      .input("PromotionImageId", sql.UniqueIdentifier, newImageId)
      .query(`
        UPDATE PromotionMaster
        SET 
          PromotionName = @PromotionName,
          PromotionType = @PromotionType,
          Description = @Description,
          PromotionAmount = @PromotionAmount,
          MinPurchaseAmount = @MinPurchaseAmount,
          DiscountValue = @DiscountValue,
          StartDate = @StartDate,
          EndDate = @EndDate,
          StartTime = @StartTime,
          EndTime = @EndTime,
          Status = @Status,
          PromotionImageUrl = @PromotionImageUrl,
          ${imageIdUpdateClause}
        WHERE PromotionId = @PromotionId
      `);

    await transaction.commit();

    res.json({
      message: "Promotion updated successfully",
      PromotionImageId: newImageId
    });
  } catch (err) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rbErr) {
        console.error("Rollback error:", rbErr.message);
      }
    }
    console.error("Error updating promotion:", err.message);
    res.status(500).json({ message: "Failed to update promotion" });
  }
});

/* ------------------- TOGGLE STATUS ------------------- */
router.patch("/:id/status", async (req, res) => {
  try {
    const promotionId = parseInt(req.params.id, 10);
    const { Status } = req.body;

    const pool = await getActivePool(req);
    await pool
      .request()
      .input("PromotionId", sql.Int, promotionId)
      .input("Status", sql.Bit, Status ? 1 : 0)
      .query(`
        UPDATE PromotionMaster
        SET Status = @Status
        WHERE PromotionId = @PromotionId
      `);

    res.json({ message: "Status updated successfully" });
  } catch (err) {
    console.error("Error toggling status:", err);
    res.status(500).json({ message: "Failed to update status", error: err.message });
  }
});

/* ------------------- DELETE PROMOTION ------------------- */
router.delete("/:id", async (req, res) => {
  try {
    const promotionId = parseInt(req.params.id, 10);
    const pool = await getActivePool(req);

    await pool
      .request()
      .input("PromotionId", sql.Int, promotionId)
      .query(`DELETE FROM PromotionMaster WHERE PromotionId = @PromotionId`);

    res.json({ message: "Promotion deleted successfully" });
  } catch (err) {
    console.error("Error deleting promotion:", err);
    res.status(500).json({ message: "Failed to delete promotion", error: err.message });
  }
});

module.exports = router;
