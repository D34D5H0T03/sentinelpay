-- =====================================================================
-- SentinelPay | 00 Reset database
--
-- DESTRUCTIVE: drops the whole sentinelpay database and creates it empty.
-- Every other file in this folder assumes this one ran first.
-- =====================================================================

DROP DATABASE IF EXISTS sentinelpay;
CREATE DATABASE sentinelpay;
USE sentinelpay;
