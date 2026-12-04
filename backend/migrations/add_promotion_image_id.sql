-- Idempotent migration: Add PromotionImageId to dbo.PromotionMaster
-- Execute against the target customer database (do NOT hardcode USE <db_name>).

IF COL_LENGTH('dbo.PromotionMaster', 'PromotionImageId') IS NULL
BEGIN
    ALTER TABLE dbo.PromotionMaster
    ADD PromotionImageId UNIQUEIDENTIFIER NULL;
    PRINT 'Added PromotionImageId UNIQUEIDENTIFIER NULL to dbo.PromotionMaster.';
END
ELSE
BEGIN
    PRINT 'Column PromotionImageId already exists on dbo.PromotionMaster.';
END
GO
