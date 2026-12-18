-- MySQL dump 10.13  Distrib 8.0.27, for Linux (x86_64)
--
-- Host: localhost    Database: solar_erp
-- ------------------------------------------------------
-- Server version	8.0.27

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `acceptances`
--

DROP TABLE IF EXISTS `acceptances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `acceptances` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `acceptance_no` varchar(40) NOT NULL,
  `result` varchar(20) NOT NULL DEFAULT 'passed',
  `accepted_at` date DEFAULT NULL,
  `grid_status` varchar(20) NOT NULL DEFAULT 'pending',
  `grid_connection_no` varchar(80) DEFAULT NULL,
  `doc_ids` json DEFAULT NULL,
  `checklist` json DEFAULT NULL,
  `customer_name` varchar(120) DEFAULT NULL,
  `customer_signature_file_id` bigint unsigned DEFAULT NULL,
  `customer_signed_at` datetime DEFAULT NULL,
  `customer_signed_by_name` varchar(80) DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_acceptances_no` (`acceptance_no`),
  UNIQUE KEY `uk_acceptances_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `acceptances`
--

/*!40000 ALTER TABLE `acceptances` DISABLE KEYS */;
/*!40000 ALTER TABLE `acceptances` ENABLE KEYS */;

--
-- Table structure for table `approval_flows`
--

DROP TABLE IF EXISTS `approval_flows`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `approval_flows` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `flow_code` varchar(40) NOT NULL,
  `name` varchar(80) NOT NULL,
  `biz_type` varchar(40) NOT NULL,
  `approver_role` enum('store_manager','admin') NOT NULL DEFAULT 'store_manager',
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `description` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_flow_code` (`flow_code`),
  UNIQUE KEY `uk_flow_biz_type` (`biz_type`)
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `approval_flows`
--

/*!40000 ALTER TABLE `approval_flows` DISABLE KEYS */;
INSERT INTO `approval_flows` VALUES (1,'CUSTOMER_DELETE','客户删除审批','customer_delete','store_manager',1,'店长初审通过后转系统管理员终审，终审通过后删除客户','2026-12-07 17:28:41','2026-12-07 17:28:41'),(2,'CUSTOMER_LEVEL','客户分级变更审批','customer_level','store_manager',1,'店员修改客户分级后由店长审批','2026-12-07 17:28:41','2026-12-07 17:28:41'),(3,'CUSTOMER_OWNER','客户所属销售变更审批','customer_owner','admin',1,'客户所属销售变更由系统管理员审批','2026-12-07 17:28:41','2026-12-07 17:28:41'),(4,'QUOTE','报价审批','quote','store_manager',1,'项目报价提交后由店长审批','2026-12-07 17:28:41','2026-12-07 17:28:41'),(5,'MATERIAL_ISSUE','领料审批','material_issue','store_manager',1,'领料申请提交后由店长审批','2026-12-07 17:28:41','2026-12-07 17:28:41'),(6,'LEAD_CLAIM','线索认领审批','lead_claim','store_manager',1,'店员主动认领公共池线索后由店长审批，通过后完成归属','2026-12-08 04:08:46','2026-12-08 04:08:46'),(7,'STRUCTURAL_QUOTE','结构工程报价审批','structural_quote','store_manager',1,'勘测员/结构工程师提交结构工程报价，店长审批通过后自动并入方案报价','2026-12-08 10:26:46','2026-12-08 10:26:46'),(8,'ELECTRICAL_QUOTE','电气工程报价审批','electrical_quote','store_manager',1,'电气工程师提交完整电气BOM与人天报价，店长审批后并入方案报价','2026-12-15 08:12:55','2026-12-15 08:12:55');
/*!40000 ALTER TABLE `approval_flows` ENABLE KEYS */;

--
-- Table structure for table `audit_logs`
--

DROP TABLE IF EXISTS `audit_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `module` varchar(40) NOT NULL,
  `entity` varchar(60) NOT NULL,
  `entity_id` varchar(60) DEFAULT NULL,
  `action` varchar(40) NOT NULL,
  `actor_id` bigint unsigned DEFAULT NULL,
  `actor_name` varchar(80) DEFAULT NULL,
  `before_json` json DEFAULT NULL,
  `after_json` json DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_entity` (`entity`,`entity_id`),
  KEY `idx_audit_module` (`module`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=446 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `audit_logs`
--

/*!40000 ALTER TABLE `audit_logs` DISABLE KEYS */;
INSERT INTO `audit_logs` VALUES (12,'auth','user','13','update',1,'系统管理员','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"81983022\", \"status\": \"active\", \"store_id\": null, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 18:18:31\", \"last_login_at\": \"2026-11-30 18:18:31\"}','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"81983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 18:21:02\", \"last_login_at\": \"2026-11-30 18:18:31\"}',NULL,'2026-11-30 10:21:02'),(13,'auth','user','14','create',1,'系统管理员',NULL,'{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"0965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-11-30 18:21:59\", \"last_login_at\": null}',NULL,'2026-11-30 10:21:59'),(14,'auth','user','13','update',1,'系统管理员','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"81983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 18:21:02\", \"last_login_at\": \"2026-11-30 18:18:31\"}','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+85581983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 18:23:32\", \"last_login_at\": \"2026-11-30 18:18:31\"}',NULL,'2026-11-30 10:23:32'),(15,'auth','user','14','update',1,'系统管理员','{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"0965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-11-30 18:21:59\", \"last_login_at\": null}','{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"+855965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-11-30 18:23:40\", \"last_login_at\": null}',NULL,'2026-11-30 10:23:40'),(16,'auth','user','15','create',1,'系统管理员',NULL,'{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+85593938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"tib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-11-30 19:03:32\", \"last_login_at\": null}',NULL,'2026-11-30 11:03:32'),(17,'auth','user','15','update',1,'系统管理员','{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+85593938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"tib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-11-30 19:03:32\", \"last_login_at\": null}','{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+855093938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"tib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-11-30 19:11:13\", \"last_login_at\": null}',NULL,'2026-11-30 11:11:13'),(18,'auth','user','14','update',1,'系统管理员','{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"+855965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-11-30 18:58:47\", \"last_login_at\": \"2026-11-30 18:58:47\"}','{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"+8550965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-11-30 19:11:18\", \"last_login_at\": \"2026-11-30 18:58:47\"}',NULL,'2026-11-30 11:11:18'),(19,'auth','user','13','update',1,'系统管理员','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+85581983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 18:23:32\", \"last_login_at\": \"2026-11-30 18:18:31\"}','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+855081983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 19:11:26\", \"last_login_at\": \"2026-11-30 18:18:31\"}',NULL,'2026-11-30 11:11:26'),(21,'auth','user','13','update',1,'系统管理员','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+855081983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 19:11:26\", \"last_login_at\": \"2026-11-30 18:18:31\"}','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+855081983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-11-30 19:13:45\", \"last_login_at\": \"2026-11-30 18:18:31\"}',NULL,'2026-11-30 11:13:45'),(22,'pdm','product','28','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-01 06:40:49'),(23,'pdm','product','27','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-01 06:40:54'),(24,'pdm','product','26','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-01 06:40:57'),(25,'pdm','product','25','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-01 06:41:02'),(26,'pdm','product','22','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-01 06:41:05'),(27,'pdm','product','29','update',1,'系统管理员','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 14:37:15\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 15:27:07\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 07:27:07'),(28,'pdm','product','28','update',1,'系统管理员','{\"id\": 28, \"code\": \"PRD0107\", \"name\": \"Shinefar SF-M18/G144 双玻组件 595W\", \"spec\": \"595W 单晶双玻 132片 / 效率 23.03% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144595\", \"status\": \"inactive\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 595W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 595W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.5, \"isc_a\": 15.4, \"vmp_v\": 41.03, \"voc_v\": 48.78, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 595, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.03, \"noct_imp_a\": 11.67, \"noct_isc_a\": 12.44, \"noct_vmp_v\": 38.41, \"noct_voc_v\": 46.04, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 448, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.07, \"bifacial_isc_a\": 17.06, \"bifacial_vmp_v\": 41.03, \"bifacial_voc_v\": 48.78, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 659, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 14:40:49\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 28, \"code\": \"PRD0107\", \"name\": \"Shinefar SF-M18/G144 双玻组件 595W\", \"spec\": \"595W 单晶双玻 132片 / 效率 23.03% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144595\", \"status\": \"inactive\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 595W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 595W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.5, \"isc_a\": 15.4, \"vmp_v\": 41.03, \"voc_v\": 48.78, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 595, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.03, \"noct_imp_a\": 11.67, \"noct_isc_a\": 12.44, \"noct_vmp_v\": 38.41, \"noct_voc_v\": 46.04, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 448, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.07, \"bifacial_isc_a\": 17.06, \"bifacial_vmp_v\": 41.03, \"bifacial_voc_v\": 48.78, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 659, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 15:27:14\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 07:27:14'),(29,'pdm','product','27','update',1,'系统管理员','{\"id\": 27, \"code\": \"PRD0106\", \"name\": \"Shinefar SF-M18/G144 双玻组件 585W\", \"spec\": \"585W 单晶双玻 132片 / 效率 22.65% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144585\", \"status\": \"inactive\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 585W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 585W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.4, \"isc_a\": 15.26, \"vmp_v\": 40.63, \"voc_v\": 48.38, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 585, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 22.65, \"noct_imp_a\": 11.59, \"noct_isc_a\": 12.33, \"noct_vmp_v\": 38.03, \"noct_voc_v\": 45.67, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 441, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 15.96, \"bifacial_isc_a\": 16.91, \"bifacial_vmp_v\": 40.63, \"bifacial_voc_v\": 48.38, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 648, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 14:40:54\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 27, \"code\": \"PRD0106\", \"name\": \"Shinefar SF-M18/G144 双玻组件 585W\", \"spec\": \"585W 单晶双玻 132片 / 效率 22.65% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144585\", \"status\": \"inactive\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 585W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 585W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.4, \"isc_a\": 15.26, \"vmp_v\": 40.63, \"voc_v\": 48.38, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 585, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 22.65, \"noct_imp_a\": 11.59, \"noct_isc_a\": 12.33, \"noct_vmp_v\": 38.03, \"noct_voc_v\": 45.67, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 441, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 15.96, \"bifacial_isc_a\": 16.91, \"bifacial_vmp_v\": 40.63, \"bifacial_voc_v\": 48.38, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 648, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 15:27:17\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 07:27:17'),(30,'pdm','product','26','update',1,'系统管理员','{\"id\": 26, \"code\": \"PRD0105\", \"name\": \"Shinefar SF-M18/G144 双玻组件 580W\", \"spec\": \"580W 单晶双玻 132片 / 效率 22.45% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144580\", \"status\": \"inactive\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 580W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 580W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.35, \"isc_a\": 15.21, \"vmp_v\": 40.42, \"voc_v\": 48.18, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 580, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 22.45, \"noct_imp_a\": 11.55, \"noct_isc_a\": 12.29, \"noct_vmp_v\": 37.84, \"noct_voc_v\": 45.48, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 437, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 15.9, \"bifacial_isc_a\": 16.85, \"bifacial_vmp_v\": 40.42, \"bifacial_voc_v\": 48.18, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 643, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 14:40:57\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 26, \"code\": \"PRD0105\", \"name\": \"Shinefar SF-M18/G144 双玻组件 580W\", \"spec\": \"580W 单晶双玻 132片 / 效率 22.45% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144580\", \"status\": \"inactive\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 580W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 580W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.35, \"isc_a\": 15.21, \"vmp_v\": 40.42, \"voc_v\": 48.18, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 580, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 22.45, \"noct_imp_a\": 11.55, \"noct_isc_a\": 12.29, \"noct_vmp_v\": 37.84, \"noct_voc_v\": 45.48, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 437, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 15.9, \"bifacial_isc_a\": 16.85, \"bifacial_vmp_v\": 40.42, \"bifacial_voc_v\": 48.18, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 643, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 15:27:26\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 07:27:26'),(31,'pdm','product','24','update',1,'系统管理员','{\"id\": 24, \"code\": \"PRD0103\", \"name\": \"Techfine QD/QA 系列逆变器 6248MH\", \"spec\": \"6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"6248MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 6248MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 6248MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 14:29:09\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 24, \"code\": \"PRD0103\", \"name\": \"Techfine QD/QA 系列逆变器 6248MH\", \"spec\": \"6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"6248MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 6248MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 6248MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}, \"cost_price\": \"280.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"380.00\", \"updated_at\": \"2026-12-01 15:32:21\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:32:21'),(32,'pdm','product','23','update',1,'系统管理员','{\"id\": 23, \"code\": \"PRD0102\", \"name\": \"Techfine QD/QA 系列逆变器 3624MH\", \"spec\": \"3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"3624MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 3624MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 3624MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 14:29:09\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 23, \"code\": \"PRD0102\", \"name\": \"Techfine QD/QA 系列逆变器 3624MH\", \"spec\": \"3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"3624MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 3624MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 3624MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}, \"cost_price\": \"200.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"290.00\", \"updated_at\": \"2026-12-01 15:32:44\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:32:44'),(33,'pdm','product','24','update',1,'系统管理员','{\"id\": 24, \"code\": \"PRD0103\", \"name\": \"Techfine QD/QA 系列逆变器 6248MH\", \"spec\": \"6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"6248MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 6248MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 6248MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}, \"cost_price\": \"280.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"380.00\", \"updated_at\": \"2026-12-01 15:32:21\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 24, \"code\": \"PRD0103\", \"name\": \"Techfine QD/QA 系列逆变器 6248MH\", \"spec\": \"6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"6248MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 6248MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 6248MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}, \"cost_price\": \"282.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"384.00\", \"updated_at\": \"2026-12-01 15:33:02\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:33:02'),(34,'pdm','product','23','update',1,'系统管理员','{\"id\": 23, \"code\": \"PRD0102\", \"name\": \"Techfine QD/QA 系列逆变器 3624MH\", \"spec\": \"3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"3624MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 3624MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 3624MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}, \"cost_price\": \"200.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"290.00\", \"updated_at\": \"2026-12-01 15:32:44\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 23, \"code\": \"PRD0102\", \"name\": \"Techfine QD/QA 系列逆变器 3624MH\", \"spec\": \"3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"3624MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 3624MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 3624MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}, \"cost_price\": \"195.60\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"297.30\", \"updated_at\": \"2026-12-01 15:33:16\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:33:16'),(35,'pdm','product','24','update',1,'系统管理员','{\"id\": 24, \"code\": \"PRD0103\", \"name\": \"Techfine QD/QA 系列逆变器 6248MH\", \"spec\": \"6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"6248MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 6248MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 6248MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}, \"cost_price\": \"282.00\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"384.00\", \"updated_at\": \"2026-12-01 15:33:02\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 24, \"code\": \"PRD0103\", \"name\": \"Techfine QD/QA 系列逆变器 6248MH\", \"spec\": \"6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"6248MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 6248MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 6248MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}, \"cost_price\": \"282.16\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"412.37\", \"updated_at\": \"2026-12-01 15:33:37\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:33:37'),(36,'pdm','product','23','update',1,'系统管理员','{\"id\": 23, \"code\": \"PRD0102\", \"name\": \"Techfine QD/QA 系列逆变器 3624MH\", \"spec\": \"3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"3624MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 3624MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 3624MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}, \"cost_price\": \"195.60\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"297.30\", \"updated_at\": \"2026-12-01 15:33:16\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 23, \"code\": \"PRD0102\", \"name\": \"Techfine QD/QA 系列逆变器 3624MH\", \"spec\": \"3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波\", \"unit\": \"pcs\", \"brand\": \"Techfine\", \"model\": \"3624MH\", \"status\": \"active\", \"name_en\": \"Techfine QD/QA Series Inverter 3624MH\", \"name_km\": \"អ៊ីនវើរទ័រ Techfine QD/QA 3624MH\", \"category\": \"inverter\", \"spec_json\": {\"lcd\": \"可显示运行模式/负载/输入/输出等\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"波特率2400\", \"phases\": \"单相（L+N+PE）\", \"altitude\": \"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040\", \"overload\": \"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%\", \"parallel\": \"无并机功能\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"纯正弦波\", \"comm_slot\": \"锂电池BMS通信卡、WIFI卡等\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"计算机设备10ms，家用电器20ms\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(自动适应)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%~95%（非冷凝）\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}, \"cost_price\": \"195.68\", \"created_at\": \"2026-12-01 14:29:09\", \"sale_price\": \"297.30\", \"updated_at\": \"2026-12-01 15:33:50\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:33:50'),(37,'pdm','product','29','update',1,'系统管理员','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 15:27:07\", \"supplier_id\": 3, \"product_type\": \"material\"}','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"82.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"87.00\", \"updated_at\": \"2026-12-01 15:34:23\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 07:34:23'),(38,'pdm','product','29','update',1,'系统管理员','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"82.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"87.00\", \"updated_at\": \"2026-12-01 15:34:23\", \"supplier_id\": 3, \"product_type\": \"material\"}','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"80.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"87.00\", \"updated_at\": \"2026-12-01 15:34:31\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 07:34:31'),(40,'master','suppliers','7','create',1,'系统管理员',NULL,'{\"id\": 7, \"code\": \"SUP0105\", \"name\": \"Techfine\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": null, \"contact\": null, \"created_at\": \"2026-12-01 15:36:50\", \"updated_at\": \"2026-12-01 15:36:50\", \"service_email\": null, \"service_phone\": null, \"service_contact\": \"谢经理\"}',NULL,'2026-12-01 07:36:50'),(43,'master','suppliers','7','update',1,'系统管理员','{\"id\": 7, \"code\": \"SUP0105\", \"name\": \"Techfine\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": null, \"contact\": null, \"created_at\": \"2026-12-01 15:36:50\", \"updated_at\": \"2026-12-01 15:36:50\", \"service_email\": null, \"service_phone\": null, \"service_contact\": \"谢经理\"}','{\"id\": 7, \"code\": \"SUP0105\", \"name\": \"广东泰琪丰Techfine\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": null, \"contact\": null, \"created_at\": \"2026-12-01 15:36:50\", \"updated_at\": \"2026-12-01 15:38:40\", \"service_email\": null, \"service_phone\": null, \"service_contact\": \"谢经理\"}',NULL,'2026-12-01 07:38:40'),(44,'master','suppliers','6','update',1,'系统管理员','{\"id\": 6, \"code\": \"SUP0104\", \"name\": \"CECEP Solar\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": \"No.9 Beishan Road, Zhenjiang New District, Zhenjiang City, Jiangsu Province, P.R.China\", \"contact\": \"Sun Yanqin\", \"created_at\": \"2026-12-01 15:23:10\", \"updated_at\": \"2026-12-01 15:23:10\", \"service_email\": null, \"service_phone\": null, \"service_contact\": null}','{\"id\": 6, \"code\": \"SUP0104\", \"name\": \"中节能CECEP Solar\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": \"No.9 Beishan Road, Zhenjiang New District, Zhenjiang City, Jiangsu Province, P.R.China\", \"contact\": \"Sun Yanqin\", \"created_at\": \"2026-12-01 15:23:10\", \"updated_at\": \"2026-12-01 15:42:44\", \"service_email\": null, \"service_phone\": null, \"service_contact\": null}',NULL,'2026-12-01 07:42:44'),(46,'master','suppliers','6','update',1,'系统管理员','{\"id\": 6, \"code\": \"SUP0104\", \"name\": \"中节能CECEP Solar\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": \"No.9 Beishan Road, Zhenjiang New District, Zhenjiang City, Jiangsu Province, P.R.China\", \"contact\": \"Sun Yanqin\", \"created_at\": \"2026-12-01 15:23:10\", \"updated_at\": \"2026-12-01 15:42:44\", \"service_email\": null, \"service_phone\": null, \"service_contact\": null}','{\"id\": 6, \"code\": \"SUP0104\", \"name\": \"中节能太阳能 CECEP Solar\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": \"No.9 Beishan Road, Zhenjiang New District, Zhenjiang City, Jiangsu Province, P.R.China\", \"contact\": \"Sun Yanqin\", \"created_at\": \"2026-12-01 15:23:10\", \"updated_at\": \"2026-12-01 15:43:01\", \"service_email\": null, \"service_phone\": null, \"service_contact\": null}',NULL,'2026-12-01 07:43:01'),(47,'master','suppliers','7','update',1,'系统管理员','{\"id\": 7, \"code\": \"SUP0105\", \"name\": \"广东泰琪丰Techfine\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": null, \"contact\": null, \"created_at\": \"2026-12-01 15:36:50\", \"updated_at\": \"2026-12-01 15:38:40\", \"service_email\": null, \"service_phone\": null, \"service_contact\": \"谢经理\"}','{\"id\": 7, \"code\": \"SUP0105\", \"name\": \"广东泰琪丰 Techfine\", \"email\": null, \"phone\": null, \"status\": \"active\", \"address\": null, \"contact\": null, \"created_at\": \"2026-12-01 15:36:50\", \"updated_at\": \"2026-12-01 15:43:06\", \"service_email\": null, \"service_phone\": null, \"service_contact\": \"谢经理\"}',NULL,'2026-12-01 07:43:06'),(50,'pdm','product','30','create',1,'系统管理员',NULL,'{\"id\": 30, \"code\": \"PRD0109\", \"name\": \"光伏支架\", \"spec\": null, \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"PV Bracket - Beam\", \"name_km\": \"PV Bracket - Beam\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 2.5}, \"cost_price\": \"2.40\", \"created_at\": \"2026-12-01 15:47:07\", \"sale_price\": \"3.20\", \"updated_at\": \"2026-12-01 15:47:07\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 07:47:07'),(57,'pdm','product','32','update',1,'系统管理员','{\"id\": 32, \"code\": \"PRD0110\", \"name\": \"Felicity FLA48350TG2 储能电池 17.5kWh\", \"spec\": \"17.5kWh 磷酸铁锂 / 51.2V / 175A / 8000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48350TG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48350TG2 17.5kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 8000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8750, \"scalability\": \"最多 15 台并联（262.5kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 17.5, \"installation\": \"落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 175, \"net_weight_kg\": 115, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 300, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 133.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"948×533×441mm\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 16:19:00\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 16:19:00\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 32, \"code\": \"PRD0110\", \"name\": \"Felicity FLA48350TG2 储能电池 17.5kWh\", \"spec\": \"17.5kWh 磷酸铁锂 / 51.2V / 175A / 8000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48350TG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48350TG2 17.5kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 8000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8750, \"scalability\": \"最多 15 台并联（262.5kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 17.5, \"installation\": \"落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 175, \"net_weight_kg\": 115, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 300, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 133.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"948×533×441mm\"}, \"cost_price\": \"1650.00\", \"created_at\": \"2026-12-01 16:19:00\", \"sale_price\": \"2350.00\", \"updated_at\": \"2026-12-01 16:23:04\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-01 08:23:04'),(58,'pdm','product','33','create',1,'系统管理员',NULL,'{\"id\": 33, \"code\": \"PRD0111\", \"name\": \"Bracket - Post\", \"spec\": null, \"unit\": \"pcs\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"Bracket - Post\", \"name_km\": \"Bracket - Post\", \"category\": \"bracket\", \"spec_json\": {}, \"cost_price\": \"3.90\", \"created_at\": \"2026-12-01 16:23:51\", \"sale_price\": \"5.10\", \"updated_at\": \"2026-12-01 16:23:51\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:23:51'),(59,'pdm','product','33','update',1,'系统管理员','{\"id\": 33, \"code\": \"PRD0111\", \"name\": \"Bracket - Post\", \"spec\": null, \"unit\": \"pcs\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"Bracket - Post\", \"name_km\": \"Bracket - Post\", \"category\": \"bracket\", \"spec_json\": {}, \"cost_price\": \"3.90\", \"created_at\": \"2026-12-01 16:23:51\", \"sale_price\": \"5.10\", \"updated_at\": \"2026-12-01 16:23:51\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 33, \"code\": \"PRD0111\", \"name\": \"Bracket - Post\", \"spec\": null, \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"Bracket - Post\", \"name_km\": \"Bracket - Post\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 3}, \"cost_price\": \"3.90\", \"created_at\": \"2026-12-01 16:23:51\", \"sale_price\": \"5.10\", \"updated_at\": \"2026-12-01 16:24:45\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:24:45'),(60,'pdm','product','30','update',1,'系统管理员','{\"id\": 30, \"code\": \"PRD0109\", \"name\": \"光伏支架\", \"spec\": null, \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"PV Bracket - Beam\", \"name_km\": \"PV Bracket - Beam\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 2.5}, \"cost_price\": \"2.40\", \"created_at\": \"2026-12-01 15:47:07\", \"sale_price\": \"3.20\", \"updated_at\": \"2026-12-01 15:47:07\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 30, \"code\": \"PRD0109\", \"name\": \"PV Bracket - Beam\", \"spec\": \"42*42*2.5\", \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"PV Bracket - Beam\", \"name_km\": \"PV Bracket - Beam\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 2.5}, \"cost_price\": \"2.40\", \"created_at\": \"2026-12-01 15:47:07\", \"sale_price\": \"3.20\", \"updated_at\": \"2026-12-01 16:25:06\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:25:06'),(61,'pdm','product','33','update',1,'系统管理员','{\"id\": 33, \"code\": \"PRD0111\", \"name\": \"Bracket - Post\", \"spec\": null, \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"Bracket - Post\", \"name_km\": \"Bracket - Post\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 3}, \"cost_price\": \"3.90\", \"created_at\": \"2026-12-01 16:23:51\", \"sale_price\": \"5.10\", \"updated_at\": \"2026-12-01 16:24:45\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 33, \"code\": \"PRD0111\", \"name\": \"PV Bracket - Post\", \"spec\": \"42*52*3.0\", \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"Bracket - Post\", \"name_km\": \"Bracket - Post\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 3}, \"cost_price\": \"3.90\", \"created_at\": \"2026-12-01 16:23:51\", \"sale_price\": \"5.10\", \"updated_at\": \"2026-12-01 16:25:27\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:25:27'),(62,'pdm','product','29','update',1,'系统管理员','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"80.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"87.00\", \"updated_at\": \"2026-12-01 15:34:31\", \"supplier_id\": 3, \"product_type\": \"material\"}','{\"id\": 29, \"code\": \"PRD0108\", \"name\": \"Shinefar SF-M18/G144 双玻组件 600W\", \"spec\": \"600W 单晶双玻 132片 / 效率 23.23% / 2278×1134×30mm / 双面率10%\", \"unit\": \"pcs\", \"brand\": \"Shinefar\", \"model\": \"SF-M18/G144600\", \"status\": \"active\", \"name_en\": \"Shinefar SF-M18/G144 Bifacial Module 600W\", \"name_km\": \"ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W\", \"category\": \"module\", \"spec_json\": {\"cable\": \"4.0mm²，300mm\", \"cells\": 132, \"frame\": \"阳极氧化铝合金（可定制颜色）\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37片/托盘，740片/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"单晶 182±1.5×99.5±1.5\", \"connector\": \"MC4 兼容\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"热强化玻璃 2.0mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"高透太阳能玻璃 2.0mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}, \"cost_price\": \"80.00\", \"created_at\": \"2026-12-01 14:37:15\", \"sale_price\": \"90.00\", \"updated_at\": \"2026-12-01 16:26:12\", \"supplier_id\": 3, \"product_type\": \"material\"}',NULL,'2026-12-01 08:26:12'),(63,'pdm','product','34','create',1,'系统管理员',NULL,'{\"id\": 34, \"code\": \"PRD0112\", \"name\": \"PV Combination Box 2-1\", \"spec\": \"2 in 1 out\", \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 2-1\", \"name_km\": \"PV Combination Box 2-1\", \"category\": \"other\", \"spec_json\": {\"ip\": \"ip65\"}, \"cost_price\": \"50.00\", \"created_at\": \"2026-12-01 16:33:32\", \"sale_price\": \"70.00\", \"updated_at\": \"2026-12-01 16:33:32\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:33:32'),(64,'pdm','product','35','create',1,'系统管理员',NULL,'{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"80.00\", \"updated_at\": \"2026-12-01 16:34:19\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:34:19'),(65,'pdm','product','35','update',1,'系统管理员','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"80.00\", \"updated_at\": \"2026-12-01 16:34:19\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"80.00\", \"updated_at\": \"2026-12-01 16:34:46\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:34:46'),(66,'pdm','product','36','create',1,'系统管理员',NULL,'{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"80.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"120.00\", \"updated_at\": \"2026-12-01 16:35:44\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:35:44'),(67,'pdm','product','36','update',1,'系统管理员','{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"80.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"120.00\", \"updated_at\": \"2026-12-01 16:35:44\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"78.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"105.00\", \"updated_at\": \"2026-12-01 16:36:02\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:36:02'),(68,'pdm','product','37','create',1,'系统管理员',NULL,'{\"id\": 37, \"code\": \"PRD0115\", \"name\": \"PVF-1 Cable 6mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 6mm\", \"name_km\": \"PVF-1 Cable 6mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.30\", \"created_at\": \"2026-12-01 16:38:42\", \"sale_price\": \"1.70\", \"updated_at\": \"2026-12-01 16:38:42\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:38:42'),(69,'pdm','product','38','create',1,'系统管理员',NULL,'{\"id\": 38, \"code\": \"PRD0116\", \"name\": \"PVF-1 Cable 4mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 4mm\", \"name_km\": \"PVF-1 Cable 4mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.00\", \"created_at\": \"2026-12-01 16:39:13\", \"sale_price\": \"1.50\", \"updated_at\": \"2026-12-01 16:39:13\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:39:13'),(70,'pdm','product','37','update',1,'系统管理员','{\"id\": 37, \"code\": \"PRD0115\", \"name\": \"PVF-1 Cable 6mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 6mm\", \"name_km\": \"PVF-1 Cable 6mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.30\", \"created_at\": \"2026-12-01 16:38:42\", \"sale_price\": \"1.70\", \"updated_at\": \"2026-12-01 16:38:42\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 37, \"code\": \"PRD0115\", \"name\": \"PVF-1 Cable 6mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 6mm\", \"name_km\": \"PVF-1 Cable 6mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.30\", \"created_at\": \"2026-12-01 16:38:42\", \"sale_price\": \"1.90\", \"updated_at\": \"2026-12-01 16:39:25\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:39:25'),(71,'pdm','product','36','update',1,'系统管理员','{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"78.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"105.00\", \"updated_at\": \"2026-12-01 16:36:02\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"78.00\", \"updated_at\": \"2026-12-01 16:40:46\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:40:46'),(72,'pdm','product','34','update',1,'系统管理员','{\"id\": 34, \"code\": \"PRD0112\", \"name\": \"PV Combination Box 2-1\", \"spec\": \"2 in 1 out\", \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 2-1\", \"name_km\": \"PV Combination Box 2-1\", \"category\": \"other\", \"spec_json\": {\"ip\": \"ip65\"}, \"cost_price\": \"50.00\", \"created_at\": \"2026-12-01 16:33:32\", \"sale_price\": \"70.00\", \"updated_at\": \"2026-12-01 16:33:32\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 34, \"code\": \"PRD0112\", \"name\": \"PV Combination Box 2-1\", \"spec\": \"2 in 1 out\", \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 2-1\", \"name_km\": \"PV Combination Box 2-1\", \"category\": \"other\", \"spec_json\": {\"ip\": \"ip65\"}, \"cost_price\": \"35.00\", \"created_at\": \"2026-12-01 16:33:32\", \"sale_price\": \"65.00\", \"updated_at\": \"2026-12-01 16:40:59\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:40:59'),(73,'pdm','product','39','create',1,'系统管理员',NULL,'{\"id\": 39, \"code\": \"PRD0117\", \"name\": \"DC Package 1\", \"spec\": \"including 2 anti-loop boxes and 1 combination box 4-2\", \"unit\": \"set\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"DC Package 1\", \"name_km\": \"DC Package 1\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"165.00\", \"created_at\": \"2026-12-01 16:45:22\", \"sale_price\": \"245.00\", \"updated_at\": \"2026-12-01 16:45:22\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 08:45:22'),(74,'pdm','product','40','create',1,'系统管理员',NULL,'{\"id\": 40, \"code\": \"PRD0118\", \"name\": \"DC Accessories 4 Strings\", \"spec\": null, \"unit\": \"set\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"DC Accessories 4 Strings\", \"name_km\": \"DC Accessories 4 Strings\", \"category\": \"combination\", \"spec_json\": null, \"cost_price\": \"165.00\", \"created_at\": \"2026-12-01 16:56:54\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 16:56:54\", \"supplier_id\": null, \"product_type\": \"combination\"}',NULL,'2026-12-01 08:56:54'),(75,'pdm','product_combination','40','save',1,'系统管理员','{\"parent_product_id\": 40}','{\"bom_cost\": 165, \"components\": [{\"qty\": 1, \"product_id\": 36}, {\"qty\": 2, \"product_id\": 35}]}',NULL,'2026-12-01 08:56:54'),(76,'pdm','product','41','create',1,'系统管理员',NULL,'{\"id\": 41, \"code\": \"PRD0119\", \"name\": \"DC Accessories 2 Strings\", \"spec\": null, \"unit\": \"set\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"DC Accessories 2 Strings\", \"name_km\": \"DC Accessories 2 Strings\", \"category\": \"combination\", \"spec_json\": null, \"cost_price\": \"90.00\", \"created_at\": \"2026-12-01 16:57:32\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 16:57:32\", \"supplier_id\": null, \"product_type\": \"combination\"}',NULL,'2026-12-01 08:57:32'),(77,'pdm','product_combination','41','save',1,'系统管理员','{\"parent_product_id\": 41}','{\"bom_cost\": 90, \"components\": [{\"qty\": 1, \"product_id\": 34}, {\"qty\": 1, \"product_id\": 35}]}',NULL,'2026-12-01 08:57:33'),(78,'pdm','product','42','create',1,'系统管理员',NULL,'{\"id\": 42, \"code\": \"PRD0120\", \"name\": \"PV Combination Box 1-1\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOALRHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 1-1\", \"name_km\": \"PV Combination Box 1-1\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"30.00\", \"created_at\": \"2026-12-01 17:08:25\", \"sale_price\": \"40.00\", \"updated_at\": \"2026-12-01 17:08:25\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:08:25'),(79,'pdm','product','35','update',1,'系统管理员','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"80.00\", \"updated_at\": \"2026-12-01 16:34:46\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"77.00\", \"updated_at\": \"2026-12-01 17:08:47\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:08:47'),(80,'pdm','product','36','update',1,'系统管理员','{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"78.00\", \"updated_at\": \"2026-12-01 16:40:46\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 36, \"code\": \"PRD0114\", \"name\": \"PV Combination Box 4-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 4-2\", \"name_km\": \"PV Combination Box 4-2\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"75.00\", \"created_at\": \"2026-12-01 16:35:44\", \"sale_price\": \"108.00\", \"updated_at\": \"2026-12-01 17:09:09\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:09:09'),(81,'pdm','product','34','update',1,'系统管理员','{\"id\": 34, \"code\": \"PRD0112\", \"name\": \"PV Combination Box 2-1\", \"spec\": \"2 in 1 out\", \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 2-1\", \"name_km\": \"PV Combination Box 2-1\", \"category\": \"other\", \"spec_json\": {\"ip\": \"ip65\"}, \"cost_price\": \"35.00\", \"created_at\": \"2026-12-01 16:33:32\", \"sale_price\": \"65.00\", \"updated_at\": \"2026-12-01 16:40:59\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 34, \"code\": \"PRD0112\", \"name\": \"PV Combination Box 2-1\", \"spec\": \"2 in 1 out\", \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Combination Box 2-1\", \"name_km\": \"PV Combination Box 2-1\", \"category\": \"other\", \"spec_json\": {\"ip\": \"ip65\"}, \"cost_price\": \"45.00\", \"created_at\": \"2026-12-01 16:33:32\", \"sale_price\": \"69.00\", \"updated_at\": \"2026-12-01 17:09:31\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:09:31'),(82,'pdm','product','35','update',1,'系统管理员','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"77.00\", \"updated_at\": \"2026-12-01 17:08:47\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"82.00\", \"updated_at\": \"2026-12-01 17:09:43\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:09:43'),(83,'pdm','product','35','update',1,'系统管理员','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"55.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"82.00\", \"updated_at\": \"2026-12-01 17:09:43\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"35.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"52.00\", \"updated_at\": \"2026-12-01 17:10:05\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:10:05'),(84,'pdm','product','35','update',1,'系统管理员','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"35.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"52.00\", \"updated_at\": \"2026-12-01 17:10:05\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"45.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"62.00\", \"updated_at\": \"2026-12-01 17:10:18\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:10:18'),(85,'pdm','product','35','update',1,'系统管理员','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"45.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"62.00\", \"updated_at\": \"2026-12-01 17:10:18\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 35, \"code\": \"PRD0113\", \"name\": \"PV Anti-loop Box 2-2\", \"spec\": null, \"unit\": \"pcs\", \"brand\": \"SOLARHUB\", \"model\": null, \"status\": \"active\", \"name_en\": \"PV Anti-loop Box\", \"name_km\": \"PV Anti-loop Box\", \"category\": \"other\", \"spec_json\": {}, \"cost_price\": \"45.00\", \"created_at\": \"2026-12-01 16:34:19\", \"sale_price\": \"68.00\", \"updated_at\": \"2026-12-01 17:10:43\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:10:43'),(86,'pdm','product','37','update',1,'系统管理员','{\"id\": 37, \"code\": \"PRD0115\", \"name\": \"PVF-1 Cable 6mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 6mm\", \"name_km\": \"PVF-1 Cable 6mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.30\", \"created_at\": \"2026-12-01 16:38:42\", \"sale_price\": \"1.90\", \"updated_at\": \"2026-12-01 16:39:25\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 37, \"code\": \"PRD0115\", \"name\": \"PVF-1 Cable 6mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 6mm\", \"name_km\": \"PVF-1 Cable 6mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.30\", \"created_at\": \"2026-12-01 16:38:42\", \"sale_price\": \"1.78\", \"updated_at\": \"2026-12-01 17:11:14\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:11:14'),(87,'pdm','product','38','update',1,'系统管理员','{\"id\": 38, \"code\": \"PRD0116\", \"name\": \"PVF-1 Cable 4mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 4mm\", \"name_km\": \"PVF-1 Cable 4mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.00\", \"created_at\": \"2026-12-01 16:39:13\", \"sale_price\": \"1.50\", \"updated_at\": \"2026-12-01 16:39:13\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 38, \"code\": \"PRD0116\", \"name\": \"PVF-1 Cable 4mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 4mm\", \"name_km\": \"PVF-1 Cable 4mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.00\", \"created_at\": \"2026-12-01 16:39:13\", \"sale_price\": \"1.41\", \"updated_at\": \"2026-12-01 17:11:25\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:11:25'),(88,'pdm','product','38','update',1,'系统管理员','{\"id\": 38, \"code\": \"PRD0116\", \"name\": \"PVF-1 Cable 4mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 4mm\", \"name_km\": \"PVF-1 Cable 4mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.00\", \"created_at\": \"2026-12-01 16:39:13\", \"sale_price\": \"1.41\", \"updated_at\": \"2026-12-01 17:11:25\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 38, \"code\": \"PRD0116\", \"name\": \"PVF-1 Cable 4mm\", \"spec\": null, \"unit\": \"m\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"PVF-1 Cable 4mm\", \"name_km\": \"PVF-1 Cable 4mm\", \"category\": \"cable\", \"spec_json\": {}, \"cost_price\": \"1.00\", \"created_at\": \"2026-12-01 16:39:13\", \"sale_price\": \"1.33\", \"updated_at\": \"2026-12-01 17:11:38\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:11:38'),(89,'pdm','product','30','update',1,'系统管理员','{\"id\": 30, \"code\": \"PRD0109\", \"name\": \"PV Bracket - Beam\", \"spec\": \"42*42*2.5\", \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"PV Bracket - Beam\", \"name_km\": \"PV Bracket - Beam\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 2.5}, \"cost_price\": \"2.40\", \"created_at\": \"2026-12-01 15:47:07\", \"sale_price\": \"3.20\", \"updated_at\": \"2026-12-01 16:25:06\", \"supplier_id\": null, \"product_type\": \"material\"}','{\"id\": 30, \"code\": \"PRD0109\", \"name\": \"PV Bracket - Beam\", \"spec\": \"42*42*2.5\", \"unit\": \"m\", \"brand\": \"晨翔\", \"model\": \"C\", \"status\": \"active\", \"name_en\": \"PV Bracket - Beam\", \"name_km\": \"PV Bracket - Beam\", \"category\": \"bracket\", \"spec_json\": {\"material\": \"SG350-ZM270\", \"thickness_mm\": 2.5}, \"cost_price\": \"2.36\", \"created_at\": \"2026-12-01 15:47:07\", \"sale_price\": \"3.20\", \"updated_at\": \"2026-12-01 17:12:04\", \"supplier_id\": null, \"product_type\": \"material\"}',NULL,'2026-12-01 09:12:04'),(90,'pdm','product','43','create',1,'系统管理员',NULL,'{\"id\": 43, \"code\": \"PRD0121\", \"name\": \"DC Accessories 1 String\", \"spec\": null, \"unit\": \"set\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"DC Accessories 1 String\", \"name_km\": \"DC Accessories 1 String\", \"category\": \"combination\", \"spec_json\": null, \"cost_price\": \"30.00\", \"created_at\": \"2026-12-01 17:12:38\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 17:12:38\", \"supplier_id\": null, \"product_type\": \"combination\"}',NULL,'2026-12-01 09:12:38'),(91,'pdm','product_combination','43','save',1,'系统管理员','{\"parent_product_id\": 43}','{\"bom_cost\": 30, \"components\": [{\"qty\": 1, \"product_id\": 42}]}',NULL,'2026-12-01 09:12:38'),(96,'project','customer','2','create',13,'Ngorn Veth',NULL,'{\"id\": 2, \"code\": \"CUS0002\", \"name\": \"Sokong\", \"email\": null, \"phone\": \"081983022\", \"remark\": null, \"source\": \"store\", \"address\": \"kampot\", \"store_id\": 3, \"created_at\": \"2026-12-01 18:01:55\", \"updated_at\": \"2026-12-01 18:01:55\", \"owner_user_id\": 13}',NULL,'2026-12-01 10:01:55'),(97,'project','project','2','create',13,'Ngorn Veth',NULL,'{\"status\": \"created\", \"project_no\": \"PJ202612-0002\", \"customer_name\": \"Sokong\"}','由销售单 SO20261201-0002 生成','2026-12-01 10:01:55'),(98,'finance','receipt','2','create',13,'Ngorn Veth',NULL,'{\"amount\": 2200, \"receipt_no\": \"RC20261201-0002\", \"receivable_id\": 2}',NULL,'2026-12-01 10:01:55'),(99,'sales','sales_order','2','create',13,'Ngorn Veth',NULL,'{\"order_no\": \"SO20261201-0002\", \"project_no\": \"PJ202612-0002\", \"total_amount\": 4448.37, \"deposit_amount\": 2200}',NULL,'2026-12-01 10:01:55'),(117,'system','role_permission','0','update',1,'系统管理员',NULL,'{\"role\": \"store_clerk\", \"updates\": [{\"code\": \"api:POST /pv/api/erp/inventory/issues/:id/out\", \"allowed\": false}, {\"code\": \"page:inventory\", \"allowed\": false}]}',NULL,'2026-12-01 18:45:45'),(118,'system','role_permission','0','reset',1,'系统管理员',NULL,'{\"role\": \"store_clerk\"}',NULL,'2026-12-01 18:45:45'),(119,'system','role_permission','0','update',1,'系统管理员',NULL,'{\"role\": \"store_clerk\", \"updates\": [{\"code\": \"page:inventory\", \"allowed\": false}]}',NULL,'2026-12-01 18:46:19'),(120,'system','role_permission','0','reset',1,'系统管理员',NULL,'{\"role\": \"store_clerk\"}',NULL,'2026-12-01 18:46:19'),(121,'system','role_permission','0','update',1,'系统管理员',NULL,'{\"role\": \"store_clerk\", \"updates\": [{\"code\": \"api:GET /pv/api/erp/inventory/issues\", \"allowed\": false}, {\"code\": \"page:inventory\", \"allowed\": false}]}',NULL,'2026-12-01 18:47:49'),(122,'system','role_permission','0','reset',1,'系统管理员',NULL,'{\"role\": \"store_clerk\"}',NULL,'2026-12-01 18:47:50'),(123,'system','role_permission','0','update',1,'系统管理员',NULL,'{\"role\": \"store_clerk\", \"updates\": [{\"code\": \"api:GET /pv/api/erp/inventory/issues\", \"allowed\": false}, {\"code\": \"page:inventory\", \"allowed\": false}]}',NULL,'2026-12-01 18:49:44'),(124,'system','role_permission','0','reset',1,'系统管理员',NULL,'{\"role\": \"store_clerk\"}',NULL,'2026-12-01 18:49:44'),(126,'pdm','product','46','update',1,'系统管理员','{\"id\": 46, \"code\": \"PRD0124\", \"name\": \"Felicity FLA24200WG2 储能电池 5kWh\", \"spec\": \"5kWh 磷酸铁锂 / 25.6V / 150A / 6000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA24200WG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA24200WG2 LiFePO4 Battery 5kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA24200WG2 5kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 25.6, \"dimensions\": \"445×433×194mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 3840, \"scalability\": \"最多 15 台并联（75kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 5, \"installation\": \"壁挂 / 落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"28.8V\", \"max_current_a\": 150, \"net_weight_kg\": 37, \"charge_voltage\": \"28.8V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 200, \"warranty_years\": 7, \"cut_off_voltage\": \"24V\", \"gross_weight_kg\": 42, \"protection_level\": \"IP21\", \"operating_voltage\": \"22.4-28.8V\", \"package_dimension\": \"555×547×262mm\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 18:27:20\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 18:27:20\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 46, \"code\": \"PRD0124\", \"name\": \"Felicity FLA24200WG2 储能电池 5kWh\", \"spec\": \"5kWh 磷酸铁锂 / 25.6V / 150A / 6000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA24200WG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA24200WG2 LiFePO4 Battery 5kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA24200WG2 5kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 25.6, \"dimensions\": \"445×433×194mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 3840, \"scalability\": \"最多 15 台并联（75kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 5, \"installation\": \"壁挂 / 落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"28.8V\", \"max_current_a\": 150, \"net_weight_kg\": 37, \"charge_voltage\": \"28.8V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 200, \"warranty_years\": 7, \"cut_off_voltage\": \"24V\", \"gross_weight_kg\": 42, \"protection_level\": \"IP21\", \"operating_voltage\": \"22.4-28.8V\", \"package_dimension\": \"555×547×262mm\"}, \"cost_price\": \"500.00\", \"created_at\": \"2026-12-01 18:27:20\", \"sale_price\": \"650.00\", \"updated_at\": \"2026-12-02 10:41:15\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-02 02:41:15'),(127,'pdm','product','45','update',1,'系统管理员','{\"id\": 45, \"code\": \"PRD0123\", \"name\": \"Felicity FLA48100 储能电池 5.12kWh\", \"spec\": \"5.12kWh 磷酸铁锂 / 51.2V / 150A / 6000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48100\", \"status\": \"active\", \"name_en\": \"Felicity FLA48100 LiFePO4 Battery 5.12kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48100 5.12kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"663×400×178mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 7500, \"scalability\": \"最多 15 台并联（76.8kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 5.12, \"installation\": \"壁挂 / 落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 150, \"net_weight_kg\": 48, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 150, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 55, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"782×522×262mm\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 18:27:20\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 18:27:20\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 45, \"code\": \"PRD0123\", \"name\": \"Felicity FLA48100 储能电池 5.12kWh\", \"spec\": \"5.12kWh 磷酸铁锂 / 51.2V / 150A / 6000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48100\", \"status\": \"active\", \"name_en\": \"Felicity FLA48100 LiFePO4 Battery 5.12kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48100 5.12kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"663×400×178mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 7500, \"scalability\": \"最多 15 台并联（76.8kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 5.12, \"installation\": \"壁挂 / 落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 150, \"net_weight_kg\": 48, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 150, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 55, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"782×522×262mm\"}, \"cost_price\": \"545.00\", \"created_at\": \"2026-12-01 18:27:20\", \"sale_price\": \"665.00\", \"updated_at\": \"2026-12-02 10:41:33\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-02 02:41:33'),(128,'pdm','product','44','update',1,'系统管理员','{\"id\": 44, \"code\": \"PRD0122\", \"name\": \"Felicity FLA48300TG2 储能电池 15kWh\", \"spec\": \"15kWh 磷酸铁锂 / 51.2V / 160A / 6000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48300TG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA48300TG2 LiFePO4 Battery 15kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48300TG2 15kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8000, \"scalability\": \"最多 15 台并联（225kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 15, \"installation\": \"落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 160, \"net_weight_kg\": 118.5, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 230, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 140.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"960×555×450mm\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-01 18:27:20\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-01 18:27:20\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 44, \"code\": \"PRD0122\", \"name\": \"Felicity FLA48300TG2 储能电池 15kWh\", \"spec\": \"15kWh 磷酸铁锂 / 51.2V / 160A / 6000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48300TG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA48300TG2 LiFePO4 Battery 15kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48300TG2 15kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8000, \"scalability\": \"最多 15 台并联（225kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 15, \"installation\": \"落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 160, \"net_weight_kg\": 118.5, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 230, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 140.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"960×555×450mm\"}, \"cost_price\": \"1450.00\", \"created_at\": \"2026-12-01 18:27:20\", \"sale_price\": \"1690.00\", \"updated_at\": \"2026-12-02 10:41:47\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-02 02:41:47'),(129,'pdm','product','47','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-02 02:42:12'),(130,'pdm','product','48','disable',1,'系统管理员','{\"status\": \"active\"}','{\"status\": \"inactive\"}',NULL,'2026-12-02 02:42:17'),(131,'pdm','product','32','update',1,'系统管理员','{\"id\": 32, \"code\": \"PRD0110\", \"name\": \"Felicity FLA48350TG2 储能电池 17.5kWh\", \"spec\": \"17.5kWh 磷酸铁锂 / 51.2V / 175A / 8000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48350TG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48350TG2 17.5kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 8000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8750, \"scalability\": \"最多 15 台并联（262.5kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 17.5, \"installation\": \"落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 175, \"net_weight_kg\": 115, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 300, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 133.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"948×533×441mm\"}, \"cost_price\": \"1650.00\", \"created_at\": \"2026-12-01 16:19:00\", \"sale_price\": \"2350.00\", \"updated_at\": \"2026-12-01 16:23:04\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 32, \"code\": \"PRD0110\", \"name\": \"Felicity FLA48350TG2 储能电池 17.5kWh\", \"spec\": \"17.5kWh 磷酸铁锂 / 51.2V / 175A / 8000次循环 / IP21\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"FLA48350TG2\", \"status\": \"active\", \"name_en\": \"Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh\", \"name_km\": \"ថ្មផ្ទុកថាមពល Felicity FLA48350TG2 17.5kWh\", \"category\": \"battery\", \"spec_json\": {\"dod\": \"≥95%\", \"cycles\": 8000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"内置智能 BMS、断路器、熔断器\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8750, \"scalability\": \"最多 15 台并联（262.5kWh）\", \"battery_type\": \"磷酸铁锂 LiFePO4\", \"capacity_kwh\": 17.5, \"installation\": \"落地安装\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 175, \"net_weight_kg\": 115, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 300, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 133.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"948×533×441mm\"}, \"cost_price\": \"1600.00\", \"created_at\": \"2026-12-01 16:19:00\", \"sale_price\": \"1790.00\", \"updated_at\": \"2026-12-02 10:48:05\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-02 02:48:05'),(132,'pdm','product','49','create',1,'系统管理员',NULL,'{\"id\": 49, \"code\": \"PRD0127\", \"name\": \"6.2kW Ultra\", \"spec\": null, \"unit\": \"set\", \"brand\": null, \"model\": null, \"status\": \"active\", \"name_en\": \"6.2kW Ultra\", \"name_km\": \"6.2kW Ultra\", \"category\": \"package\", \"spec_json\": null, \"cost_price\": \"3252.16\", \"created_at\": \"2026-12-02 10:50:28\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-02 10:50:28\", \"supplier_id\": null, \"product_type\": \"package\"}',NULL,'2026-12-02 02:50:28'),(133,'pdm','product_sales','49','save',1,'系统管理员','{\"parent_product_id\": 49}','{\"bom_cost\": 3252.16, \"components\": [{\"qty\": 1, \"product_id\": 32}, {\"qty\": 16, \"product_id\": 29}, {\"qty\": 1, \"product_id\": 24}, {\"qty\": 1, \"product_id\": 41}]}',NULL,'2026-12-02 02:50:30'),(137,'project','customer','10','create',1,'系统管理员',NULL,'{\"id\": 10, \"code\": \"CUS0008\", \"name\": \"E2E-Delete-Customer\", \"email\": null, \"phone\": \"0111111111\", \"remark\": null, \"source\": \"store\", \"address\": null, \"store_id\": 3, \"created_at\": \"2026-12-02 11:18:17\", \"created_by\": 1, \"updated_at\": \"2026-12-02 11:18:17\", \"owner_user_id\": 1, \"created_by_name\": \"系统管理员\"}',NULL,'2026-12-02 03:18:17'),(141,'project','customer','11','create',13,'Ngorn Veth',NULL,'{\"id\": 11, \"code\": \"CUS0008\", \"name\": \"Veth\", \"email\": null, \"phone\": \"+855977130264\", \"remark\": null, \"source\": \"store\", \"address\": \"kampot\", \"store_id\": 3, \"created_at\": \"2026-12-02 11:39:39\", \"created_by\": 13, \"updated_at\": \"2026-12-02 11:39:39\", \"owner_user_id\": 13, \"created_by_name\": \"Ngorn Veth\"}',NULL,'2026-12-02 03:39:39'),(142,'project','project','8','create',13,'Ngorn Veth',NULL,'{\"status\": \"created\", \"project_no\": \"PJ202612-0007\", \"customer_name\": \"Veth\"}','由销售单 SO20261202-0001 生成','2026-12-02 03:39:39'),(143,'finance','receipt','3','create',13,'Ngorn Veth',NULL,'{\"amount\": 1900, \"receipt_no\": \"RC20261202-0001\", \"receivable_id\": 3}',NULL,'2026-12-02 03:39:39'),(144,'sales','sales_order','7','create',13,'Ngorn Veth',NULL,'{\"order_no\": \"SO20261202-0001\", \"project_no\": \"PJ202612-0007\", \"total_amount\": 3804, \"deposit_amount\": 1900}',NULL,'2026-12-02 03:39:39'),(146,'auth','user','16','create',1,'系统管理员',NULL,'{\"id\": 16, \"name\": \"TEST店长\", \"role\": \"store_manager\", \"email\": \"test.e2e.mgr@example.com\", \"phone\": \"+855900000001\", \"status\": \"active\", \"store_id\": 3, \"username\": \"TEST_mgr\", \"created_at\": \"2026-12-02 11:56:11\", \"updated_at\": \"2026-12-02 11:56:11\", \"last_login_at\": null}',NULL,'2026-12-02 03:56:11'),(147,'auth','user','17','create',1,'系统管理员',NULL,'{\"id\": 17, \"name\": \"TEST店员\", \"role\": \"store_clerk\", \"email\": \"test.e2e.clerk@example.com\", \"phone\": \"+855900000002\", \"status\": \"active\", \"store_id\": 3, \"username\": \"TEST_clerk\", \"created_at\": \"2026-12-02 11:56:23\", \"updated_at\": \"2026-12-02 11:56:23\", \"last_login_at\": null}',NULL,'2026-12-02 03:56:23'),(148,'auth','user','18','create',1,'系统管理员',NULL,'{\"id\": 18, \"name\": \"TEST电气\", \"role\": \"electrical_engineer\", \"email\": \"test.e2e.ee@example.com\", \"phone\": \"+855900000003\", \"status\": \"active\", \"store_id\": null, \"username\": \"TEST_ee\", \"created_at\": \"2026-12-02 11:56:46\", \"updated_at\": \"2026-12-02 11:56:46\", \"last_login_at\": null}',NULL,'2026-12-02 03:56:46'),(149,'auth','user','19','create',1,'系统管理员',NULL,'{\"id\": 19, \"name\": \"TEST结构\", \"role\": \"structural_engineer\", \"email\": \"test.e2e.se@example.com\", \"phone\": \"+855900000004\", \"status\": \"active\", \"store_id\": null, \"username\": \"TEST_se\", \"created_at\": \"2026-12-02 11:57:02\", \"updated_at\": \"2026-12-02 11:57:02\", \"last_login_at\": null}',NULL,'2026-12-02 03:57:02'),(150,'auth','user','20','create',1,'系统管理员',NULL,'{\"id\": 20, \"name\": \"TEST队长\", \"role\": \"construction_captain\", \"email\": \"test.e2e.captain@example.com\", \"phone\": \"+855900000005\", \"status\": \"active\", \"store_id\": null, \"username\": \"TEST_captain\", \"created_at\": \"2026-12-02 11:57:26\", \"updated_at\": \"2026-12-02 11:57:26\", \"last_login_at\": null}',NULL,'2026-12-02 03:57:26'),(151,'project','customer','12','create',1,'系统管理员',NULL,'{\"id\": 12, \"code\": \"CUS0009\", \"name\": \"TEST客户A\", \"email\": \"test.e2e.customer@example.com\", \"phone\": \"+855900000009\", \"remark\": \"E2E test customer\", \"source\": \"store\", \"address\": \"TEST Kampot E2E\", \"store_id\": 3, \"created_at\": \"2026-12-02 11:58:32\", \"created_by\": 1, \"updated_at\": \"2026-12-02 11:58:32\", \"owner_user_id\": 1, \"created_by_name\": \"系统管理员\"}',NULL,'2026-12-02 03:58:32'),(152,'project','project','9','create',1,'系统管理员',NULL,'{\"status\": \"created\", \"project_no\": \"PJ202612-0008\", \"customer_name\": \"TEST客户A\"}','由销售单 SO20261202-0002 生成','2026-12-02 03:59:17'),(153,'finance','receipt','4','create',1,'系统管理员',NULL,'{\"amount\": 10, \"receipt_no\": \"RC20261202-0002\", \"receivable_id\": 4}',NULL,'2026-12-02 03:59:17'),(154,'sales','sales_order','8','create',1,'系统管理员',NULL,'{\"order_no\": \"SO20261202-0002\", \"project_no\": \"PJ202612-0008\", \"total_amount\": 14.3, \"deposit_amount\": 10}',NULL,'2026-12-02 03:59:17'),(155,'sales','sales_order','8','confirm',1,'系统管理员','{\"status\": \"draft\"}','{\"status\": \"confirmed\"}',NULL,'2026-12-02 03:59:32'),(156,'master','engineers','6','create',1,'系统管理员',NULL,'{\"id\": 6, \"code\": \"ENG0002\", \"name\": \"TEST电气\", \"type\": \"electrical\", \"phone\": \"+855900000003\", \"status\": \"active\", \"user_id\": 18, \"created_at\": \"2026-12-02 12:06:04\", \"updated_at\": \"2026-12-02 12:06:04\"}',NULL,'2026-12-02 04:06:04'),(157,'master','engineers','7','create',1,'系统管理员',NULL,'{\"id\": 7, \"code\": \"ENG0003\", \"name\": \"TEST结构\", \"type\": \"structural\", \"phone\": \"+855900000004\", \"status\": \"active\", \"user_id\": 19, \"created_at\": \"2026-12-02 12:06:22\", \"updated_at\": \"2026-12-02 12:06:22\"}',NULL,'2026-12-02 04:06:22'),(158,'project','survey','2','create',1,'系统管理员',NULL,'{\"survey_no\": \"SV20261202-0001\", \"project_id\": 9}',NULL,'2026-12-02 04:06:47'),(159,'project','survey','2','submit',1,'系统管理员',NULL,'{\"status\": \"submitted\"}',NULL,'2026-12-02 04:06:57'),(160,'inventory','stock','3:38','in',1,'系统管理员','{\"qty\": 0}','{\"qty\": 20}',NULL,'2026-12-02 04:07:58'),(161,'inventory','stock','3:38','adjust',1,'系统管理员','{\"qty\": 20}','{\"qty\": 20}',NULL,'2026-12-02 04:08:54'),(162,'project','quote','2','create',1,'系统管理员',NULL,'{\"quote_no\": \"QT202612-0002\", \"final_amount\": 14.3, \"payment_terms\": {\"terms\": 12, \"down_ratio\": 30, \"down_amount\": 4.29, \"per_period_amount\": 0.83}}',NULL,'2026-12-02 04:10:02'),(163,'project','quote','2','approve',1,'系统管理员','{\"status\": \"pending\"}','{\"status\": \"approved\"}',NULL,'2026-12-02 04:10:12'),(164,'project','contract','1','sign',1,'系统管理员',NULL,'{\"amount\": 14.3, \"contract_no\": \"CT202612-0001\", \"deposit_ratio\": 30}',NULL,'2026-12-02 04:10:25'),(165,'finance','receipt','5','create',1,'系统管理员',NULL,'{\"amount\": 4.29, \"receipt_no\": \"RC20261202-0003\", \"receivable_id\": 5, \"receivable_status\": \"paid\"}',NULL,'2026-12-02 04:10:51'),(166,'inventory','material_issue','1','create',1,'系统管理员',NULL,'{\"issue_no\": \"MI20261202-0001\", \"total_cost\": 5}',NULL,'2026-12-02 04:11:17'),(167,'inventory','material_issue','1','approve',1,'系统管理员','{\"status\": \"draft\"}','{\"status\": \"approved\"}',NULL,'2026-12-02 04:11:29'),(168,'project','project','9','material_issued',1,'系统管理员','{\"status\": \"contracted\"}','{\"status\": \"material_issued\"}',NULL,'2026-12-02 04:11:36'),(169,'inventory','material_issue','1','out',1,'系统管理员','{\"status\": \"approved\"}','{\"status\": \"issued\", \"total_cost\": 5}',NULL,'2026-12-02 04:11:36'),(170,'project','construction','9','assign',1,'系统管理员',NULL,'{\"captain_name\": \"TEST队长\", \"captain_user_id\": 20}',NULL,'2026-12-02 04:11:55'),(171,'project','construction','9','complete',20,'TEST队长',NULL,'{\"status\": \"completed\"}',NULL,'2026-12-02 04:12:55'),(172,'project','acceptance','1','accept',1,'系统管理员',NULL,'{\"project_id\": 9, \"grid_status\": \"connected\", \"project_status\": \"grid_connected\"}',NULL,'2026-12-02 04:13:41'),(173,'finance','receipt','6','create',1,'系统管理员',NULL,'{\"amount\": 7.01, \"receipt_no\": \"RC20261202-0004\", \"receivable_id\": 6, \"receivable_status\": \"paid\"}',NULL,'2026-12-02 04:14:03'),(174,'finance','receipt','7','create',1,'系统管理员',NULL,'{\"amount\": 3, \"receipt_no\": \"RC20261202-0005\", \"receivable_id\": 7, \"receivable_status\": \"paid\"}',NULL,'2026-12-02 04:14:15'),(175,'project','warranty','2','create',1,'系统管理员',NULL,'{\"project_id\": 9, \"warranty_no\": \"WT202612-0001\"}',NULL,'2026-12-02 04:14:15'),(176,'project','project','9','settle',1,'系统管理员','{\"status\": \"grid_connected\"}','{\"status\": \"settled\"}',NULL,'2026-12-02 04:14:15'),(177,'aftersales','service_request','2','create',1,'系统管理员',NULL,'{\"status\": \"pending\", \"category\": \"repair\", \"request_no\": \"SR20261202-0001\", \"customer_id\": 12, \"customer_name\": \"TEST客户A\"}',NULL,'2026-12-02 04:14:47'),(178,'aftersales','service_order','1','dispatch',1,'系统管理员','{\"request_status\": \"pending\"}','{\"order_no\": \"SVO20261202-0001\", \"engineer_id\": 18, \"engineer_name\": \"TEST电气\"}',NULL,'2026-12-02 04:15:12'),(179,'aftersales','service_order','1','start',18,'TEST电气','{\"status\": \"dispatched\"}','{\"status\": \"on_site\"}',NULL,'2026-12-02 04:15:51'),(180,'aftersales','service_order','1','complete',18,'TEST电气','{\"status\": \"on_site\"}','{\"status\": \"completed\", \"solution\": \"TEST_E2E 检查逆变器接线并重启，告警消除。\", \"labor_cost\": 10, \"material_cost\": 5}',NULL,'2026-12-02 04:16:09'),(181,'project','customer','13','create',17,'TEST店员',NULL,'{\"id\": 13, \"code\": \"CUS0010\", \"name\": \"TEST_clerk客户\", \"email\": \"test.e2e.clerkcustomer@example.com\", \"phone\": \"+855900000017\", \"remark\": null, \"source\": \"store\", \"address\": \"TEST Clerk Address\", \"store_id\": 3, \"created_at\": \"2026-12-02 12:17:36\", \"created_by\": 17, \"updated_at\": \"2026-12-02 12:17:36\", \"owner_user_id\": 17, \"created_by_name\": \"TEST店员\"}',NULL,'2026-12-02 04:17:36'),(182,'project','customer','13','delete',1,'系统管理员','{\"id\": 13, \"code\": \"CUS0010\", \"name\": \"TEST_clerk客户\", \"email\": \"test.e2e.clerkcustomer@example.com\", \"phone\": \"+855900000017\", \"remark\": null, \"source\": \"store\", \"address\": \"TEST Clerk Address\", \"store_id\": 3, \"created_at\": \"2026-12-02 12:17:36\", \"created_by\": 17, \"updated_at\": \"2026-12-02 12:17:36\", \"owner_user_id\": 17, \"created_by_name\": \"TEST店员\"}',NULL,NULL,'2026-12-02 04:20:02'),(183,'project','customer','12','delete',1,'系统管理员','{\"id\": 12, \"code\": \"CUS0009\", \"name\": \"TEST客户A\", \"email\": \"test.e2e.customer@example.com\", \"phone\": \"+855900000009\", \"remark\": \"E2E test customer\", \"source\": \"store\", \"address\": \"TEST Kampot E2E\", \"store_id\": 3, \"created_at\": \"2026-12-02 11:58:32\", \"created_by\": 1, \"updated_at\": \"2026-12-02 11:58:32\", \"owner_user_id\": 1, \"created_by_name\": \"系统管理员\"}',NULL,NULL,'2026-12-02 04:20:15'),(184,'inventory','stock','3:38','adjust',1,'系统管理员','{\"qty\": 15}','{\"qty\": 1}',NULL,'2026-12-02 04:20:42'),(185,'auth','user','20','disable',1,'系统管理员','{\"id\": 20, \"name\": \"TEST队长\", \"role\": \"construction_captain\", \"email\": \"test.e2e.captain@example.com\", \"phone\": \"+855900000005\", \"status\": \"active\", \"store_id\": null, \"username\": \"TEST_captain\", \"created_at\": \"2026-12-02 11:57:26\", \"updated_at\": \"2026-12-02 12:12:15\", \"last_login_at\": \"2026-12-02 12:12:15\"}','{\"status\": \"disabled\"}',NULL,'2026-12-02 04:21:14'),(186,'auth','user','19','disable',1,'系统管理员','{\"id\": 19, \"name\": \"TEST结构\", \"role\": \"structural_engineer\", \"email\": \"test.e2e.se@example.com\", \"phone\": \"+855900000004\", \"status\": \"active\", \"store_id\": null, \"username\": \"TEST_se\", \"created_at\": \"2026-12-02 11:57:02\", \"updated_at\": \"2026-12-02 12:04:49\", \"last_login_at\": \"2026-12-02 12:04:49\"}','{\"status\": \"disabled\"}',NULL,'2026-12-02 04:21:19'),(187,'auth','user','18','disable',1,'系统管理员','{\"id\": 18, \"name\": \"TEST电气\", \"role\": \"electrical_engineer\", \"email\": \"test.e2e.ee@example.com\", \"phone\": \"+855900000003\", \"status\": \"active\", \"store_id\": null, \"username\": \"TEST_ee\", \"created_at\": \"2026-12-02 11:56:46\", \"updated_at\": \"2026-12-02 12:15:28\", \"last_login_at\": \"2026-12-02 12:15:28\"}','{\"status\": \"disabled\"}',NULL,'2026-12-02 04:21:25'),(188,'auth','user','17','disable',1,'系统管理员','{\"id\": 17, \"name\": \"TEST店员\", \"role\": \"store_clerk\", \"email\": \"test.e2e.clerk@example.com\", \"phone\": \"+855900000002\", \"status\": \"active\", \"store_id\": 3, \"username\": \"TEST_clerk\", \"created_at\": \"2026-12-02 11:56:23\", \"updated_at\": \"2026-12-02 12:16:45\", \"last_login_at\": \"2026-12-02 12:16:45\"}','{\"status\": \"disabled\"}',NULL,'2026-12-02 04:21:30'),(189,'auth','user','16','disable',1,'系统管理员','{\"id\": 16, \"name\": \"TEST店长\", \"role\": \"store_manager\", \"email\": \"test.e2e.mgr@example.com\", \"phone\": \"+855900000001\", \"status\": \"active\", \"store_id\": 3, \"username\": \"TEST_mgr\", \"created_at\": \"2026-12-02 11:56:11\", \"updated_at\": \"2026-12-02 12:18:01\", \"last_login_at\": \"2026-12-02 12:18:01\"}','{\"status\": \"disabled\"}',NULL,'2026-12-02 04:21:35'),(190,'project','survey','3','create',13,'Ngorn Veth',NULL,'{\"survey_no\": \"SV20261202-0002\", \"project_id\": 8}',NULL,'2026-12-02 07:17:02'),(191,'project','project','8','update',13,'Ngorn Veth','{\"id\": 8, \"remark\": null, \"status\": \"surveying\", \"crew_id\": null, \"store_id\": 3, \"created_at\": \"2026-12-02 11:39:39\", \"created_by\": 13, \"project_no\": \"PJ202612-0007\", \"store_code\": \"ST0001\", \"store_name\": \"SolarHub Kampot\", \"updated_at\": \"2026-12-02 15:17:02\", \"capacity_kw\": \"0.000\", \"customer_id\": 11, \"surveyor_id\": 19, \"system_type\": \"roof\", \"captain_name\": null, \"requirements\": null, \"customer_name\": \"Veth\", \"sales_user_id\": 13, \"surveyor_name\": \"TEST结构\", \"customer_phone\": \"+855977130264\", \"sales_order_id\": 7, \"captain_user_id\": null, \"contract_amount\": \"0.00\", \"sales_user_name\": \"Ngorn Veth\", \"customer_address\": \"kampot\"}','{\"id\": 8, \"remark\": null, \"status\": \"surveying\", \"crew_id\": null, \"store_id\": 3, \"created_at\": \"2026-12-02 11:39:39\", \"created_by\": 13, \"project_no\": \"PJ202612-0007\", \"updated_at\": \"2026-12-02 15:17:02\", \"capacity_kw\": \"0.000\", \"customer_id\": 11, \"surveyor_id\": 19, \"system_type\": \"roof\", \"captain_name\": null, \"requirements\": null, \"customer_name\": \"Veth\", \"sales_user_id\": 13, \"surveyor_name\": \"TEST结构\", \"customer_phone\": \"+855977130264\", \"sales_order_id\": 7, \"captain_user_id\": null, \"contract_amount\": \"0.00\", \"sales_user_name\": \"Ngorn Veth\", \"customer_address\": \"kampot\"}',NULL,'2026-12-02 07:17:37'),(192,'project','survey','3','submit',13,'Ngorn Veth',NULL,'{\"status\": \"submitted\"}',NULL,'2026-12-02 07:48:41'),(193,'auth','user','16','update',1,'系统管理员','{\"id\": 16, \"name\": \"TEST店长\", \"role\": \"store_manager\", \"email\": \"test.e2e.mgr@example.com\", \"phone\": \"+855900000001\", \"status\": \"disabled\", \"store_id\": 3, \"username\": \"TEST_mgr\", \"created_at\": \"2026-12-02 11:56:11\", \"updated_at\": \"2026-12-02 12:21:35\", \"last_login_at\": \"2026-12-02 12:18:01\"}','{\"id\": 16, \"name\": \"TEST店长\", \"role\": \"store_manager\", \"email\": \"test.e2e.mgr@example.com\", \"phone\": \"+855900000001\", \"status\": \"active\", \"store_id\": 3, \"username\": \"TEST_mgr\", \"created_at\": \"2026-12-02 11:56:11\", \"updated_at\": \"2026-12-02 16:34:38\", \"last_login_at\": \"2026-12-02 12:18:01\"}',NULL,'2026-12-02 08:34:38'),(194,'project','customer','14','create',13,'Ngorn Veth',NULL,'{\"id\": 14, \"code\": \"CUS0011\", \"name\": \"sandra\", \"email\": \"hjsdjdd\", \"phone\": \"+85512333333\", \"remark\": null, \"source\": \"referral\", \"address\": \"kampot\", \"store_id\": 3, \"created_at\": \"2026-12-02 17:07:28\", \"created_by\": 13, \"updated_at\": \"2026-12-02 17:07:28\", \"owner_user_id\": 13, \"created_by_name\": \"Ngorn Veth\"}',NULL,'2026-12-02 09:07:28'),(195,'project','project','10','create',13,'Ngorn Veth',NULL,'{\"status\": \"created\", \"project_no\": \"PJ202612-0009\", \"customer_name\": \"sandra\"}','由销售单 SO20261202-0003 生成','2026-12-02 09:08:37'),(196,'finance','receipt','8','create',13,'Ngorn Veth',NULL,'{\"amount\": 1180.5, \"receipt_no\": \"RC20261202-0006\", \"receivable_id\": 8}',NULL,'2026-12-02 09:08:37'),(197,'sales','sales_order','9','create',13,'Ngorn Veth',NULL,'{\"order_no\": \"SO20261202-0003\", \"project_no\": \"PJ202612-0009\", \"total_amount\": 2285.71, \"deposit_amount\": 1180.5}',NULL,'2026-12-02 09:08:37'),(198,'aftersales','service_request','3','create',13,'Ngorn Veth',NULL,'{\"status\": \"pending\", \"category\": \"repair\", \"request_no\": \"SR20261202-0002\", \"customer_id\": 14, \"customer_name\": \"sandra\"}',NULL,'2026-12-02 09:28:25'),(199,'project','opportunity','11','create',13,'Ngorn Veth',NULL,'{\"project_no\": \"PJ202612-0010\", \"capacity_kw\": 7, \"customer_id\": 14}',NULL,'2026-12-02 09:47:53'),(200,'project','survey','4','create',13,'Ngorn Veth',NULL,'{\"survey_no\": \"SV20261203-0001\", \"project_id\": 10}',NULL,'2026-12-03 09:00:56'),(201,'project','customer','1','delete',1,'系统管理员','{\"id\": 1, \"code\": \"CUS0001\", \"name\": \"beckham\", \"email\": null, \"phone\": \"0122222\", \"remark\": null, \"source\": \"store\", \"address\": null, \"store_id\": 3, \"created_at\": \"2026-12-01 17:39:01\", \"created_by\": 13, \"updated_at\": \"2026-12-02 11:08:51\", \"owner_user_id\": 13, \"created_by_name\": \"Ngorn Veth\"}',NULL,NULL,'2026-12-04 03:20:34'),(202,'project','customer','11','delete',1,'系统管理员','{\"id\": 11, \"code\": \"CUS0008\", \"name\": \"Veth\", \"email\": null, \"phone\": \"+855977130264\", \"remark\": null, \"source\": \"store\", \"address\": \"kampot\", \"store_id\": 3, \"created_at\": \"2026-12-02 11:39:39\", \"created_by\": 13, \"updated_at\": \"2026-12-02 11:39:39\", \"owner_user_id\": 13, \"created_by_name\": \"Ngorn Veth\"}',NULL,NULL,'2026-12-04 03:20:42'),(203,'project','customer','15','create',15,'Yib Thou',NULL,'{\"id\": 15, \"code\": \"CUS0012\", \"name\": \"Cafe House\", \"email\": \"cafehouse@gmail.com\", \"phone\": \"+85593938855\", \"remark\": null, \"source\": \"referral\", \"address\": null, \"store_id\": 3, \"created_at\": \"2026-12-06 21:14:33\", \"created_by\": 15, \"updated_at\": \"2026-12-06 21:14:33\", \"owner_user_id\": 15, \"created_by_name\": \"Yib Thou\"}',NULL,'2026-12-06 13:14:33'),(204,'sales','sales_order','9','confirm',1,'系统管理员','{\"status\": \"draft\"}','{\"status\": \"confirmed\"}',NULL,'2026-12-06 14:13:42'),(205,'project','customer','16','create',13,'Ngorn Veth',NULL,'{\"id\": 16, \"code\": \"CUS0013\", \"name\": \"Reum Sameorn\", \"email\": null, \"phone\": null, \"remark\": \"potential customer\", \"source\": \"store\", \"address\": \"GenZ stre\", \"store_id\": 3, \"created_at\": \"2026-12-07 11:08:28\", \"created_by\": 13, \"updated_at\": \"2026-12-07 11:08:28\", \"owner_user_id\": 13, \"created_by_name\": \"Ngorn Veth\"}',NULL,'2026-12-07 03:08:28'),(206,'auth','user','17','hard_delete',1,'系统管理员','{\"id\": 17, \"name\": \"TEST店员\", \"role\": \"store_clerk\", \"email\": \"test.e2e.clerk@example.com\", \"phone\": \"+855900000002\", \"status\": \"disabled\", \"store_id\": 3, \"username\": \"TEST_clerk\", \"created_at\": \"2026-12-02 11:56:23\", \"updated_at\": \"2026-12-02 12:21:30\", \"last_login_at\": \"2026-12-02 12:16:45\"}','{\"deleted\": true}',NULL,'2026-12-07 07:35:18'),(207,'auth','user','20','hard_delete',1,'系统管理员','{\"id\": 20, \"name\": \"TEST队长\", \"role\": \"construction_captain\", \"email\": \"test.e2e.captain@example.com\", \"phone\": \"+855900000005\", \"status\": \"disabled\", \"store_id\": null, \"username\": \"TEST_captain\", \"created_at\": \"2026-12-02 11:57:26\", \"updated_at\": \"2026-12-02 12:21:14\", \"last_login_at\": \"2026-12-02 12:12:15\"}','{\"deleted\": true}',NULL,'2026-12-07 07:35:42'),(208,'auth','user','19','hard_delete',1,'系统管理员','{\"id\": 19, \"name\": \"TEST结构\", \"role\": \"structural_engineer\", \"email\": \"test.e2e.se@example.com\", \"phone\": \"+855900000004\", \"status\": \"disabled\", \"store_id\": null, \"username\": \"TEST_se\", \"created_at\": \"2026-12-02 11:57:02\", \"updated_at\": \"2026-12-02 12:21:19\", \"last_login_at\": \"2026-12-02 12:04:49\"}','{\"deleted\": true}',NULL,'2026-12-07 07:35:58'),(209,'auth','user','18','hard_delete',1,'系统管理员','{\"id\": 18, \"name\": \"TEST电气\", \"role\": \"electrical_engineer\", \"email\": \"test.e2e.ee@example.com\", \"phone\": \"+855900000003\", \"status\": \"disabled\", \"store_id\": null, \"username\": \"TEST_ee\", \"created_at\": \"2026-12-02 11:56:46\", \"updated_at\": \"2026-12-02 12:21:25\", \"last_login_at\": \"2026-12-02 12:15:28\"}','{\"deleted\": true}',NULL,'2026-12-07 07:36:17'),(210,'auth','user','16','hard_delete',1,'系统管理员','{\"id\": 16, \"name\": \"TEST店长\", \"role\": \"store_manager\", \"email\": \"test.e2e.mgr@example.com\", \"phone\": \"+855900000001\", \"status\": \"active\", \"store_id\": 3, \"username\": \"TEST_mgr\", \"created_at\": \"2026-12-02 11:56:11\", \"updated_at\": \"2026-12-02 16:34:38\", \"last_login_at\": \"2026-12-02 12:18:01\"}','{\"deleted\": true}',NULL,'2026-12-07 07:36:58'),(211,'auth','user','14','update',1,'系统管理员','{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"+8550965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-12-01 15:49:00\", \"last_login_at\": \"2026-12-01 15:49:00\"}','{\"id\": 14, \"name\": \"Zhang Mincan\", \"role\": \"store_manager\", \"email\": \"zhang.mincan@heitu.tech\", \"phone\": \"+8550965359759\", \"status\": \"active\", \"store_id\": 3, \"username\": \"zhang.mincan\", \"created_at\": \"2026-11-30 18:21:59\", \"updated_at\": \"2026-12-07 15:37:14\", \"last_login_at\": \"2026-12-01 15:49:00\"}',NULL,'2026-12-07 07:37:14'),(212,'project','customer','15','level_change_request',15,'Yib Thou','{\"id\": 15, \"code\": \"CUS0012\", \"name\": \"Cafe House\", \"email\": \"cafehouse@gmail.com\", \"phone\": \"+85593938855\", \"remark\": null, \"source\": \"referral\", \"address\": null, \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-06 21:14:33\", \"created_by\": 15, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 1, \"customer_level_name\": \"A级高价值重点客户\"}',NULL,'2026-12-07 09:59:52'),(213,'project','customer','15','update',15,'Yib Thou','{\"id\": 15, \"code\": \"CUS0012\", \"name\": \"Cafe House\", \"email\": \"cafehouse@gmail.com\", \"phone\": \"+85593938855\", \"remark\": null, \"source\": \"referral\", \"address\": null, \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-06 21:14:33\", \"created_by\": 15, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 15, \"code\": \"CUS0012\", \"name\": \"Cafe House\", \"email\": \"cafehouse@gmail.com\", \"phone\": \"+85593938855\", \"remark\": null, \"source\": \"referral\", \"address\": null, \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-06 21:14:33\", \"created_by\": 15, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-07 09:59:52'),(214,'project','customer','15','level_change_approve',14,'Zhang Mincan',NULL,'{\"level\": \"A级高价值重点客户\", \"remark\": null, \"status\": \"approved\", \"request_id\": 1}',NULL,'2026-12-07 10:00:51'),(215,'project','customer','16','level_change_request',13,'Ngorn Veth','{\"id\": 16, \"code\": \"CUS0013\", \"name\": \"Reum Sameorn\", \"email\": null, \"phone\": null, \"remark\": \"potential customer\", \"source\": \"store\", \"address\": \"GenZ stre\", \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-07 11:08:28\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 3, \"customer_level_name\": \"C级潜力普通客户\"}',NULL,'2026-12-07 10:10:22'),(216,'project','customer','16','update',13,'Ngorn Veth','{\"id\": 16, \"code\": \"CUS0013\", \"name\": \"Reum Sameorn\", \"email\": null, \"phone\": null, \"remark\": \"potential customer\", \"source\": \"store\", \"address\": \"GenZ stre\", \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-07 11:08:28\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 16, \"code\": \"CUS0013\", \"name\": \"Reum Sameorn\", \"email\": null, \"phone\": null, \"remark\": \"potential customer\", \"source\": \"store\", \"address\": \"GenZ stre\", \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-07 11:08:28\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-07 10:10:22'),(217,'project','customer','16','update',13,'Ngorn Veth','{\"id\": 16, \"code\": \"CUS0013\", \"name\": \"Reum Sameorn\", \"email\": null, \"phone\": null, \"remark\": \"potential customer\", \"source\": \"store\", \"address\": \"GenZ stre\", \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-07 11:08:28\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 16, \"code\": \"CUS0013\", \"name\": \"Reum Sameorn\", \"email\": null, \"phone\": null, \"remark\": \"potential customer\", \"source\": \"store\", \"address\": \"GenZ store\", \"store_id\": 3, \"grid_type\": null, \"created_at\": \"2026-12-07 11:08:28\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 18:11:10\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-07 10:11:10'),(218,'project','lead','1','create',1,'系统管理员',NULL,'{\"id\": 1, \"phone\": \"\", \"intent\": \"Mr. Maurizio, an Italian national from Switzerland, is building his new house in Kampot. He will have three houses and plans to add solar power systems to them gradually. His requirements will grow step by step. One house was designed earlier, but he said at the end of November that it went over budget, so it is being redesigned now.\\n\\nHe prefers DEYE invertor\", \"remark\": null, \"source\": \"referral\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261207-0001\", \"store_id\": 3, \"telegram\": \"@y0mam4\", \"whatsapp\": null, \"lead_mode\": \"public\", \"claimed_at\": null, \"claimed_by\": null, \"created_at\": \"2026-12-07 21:08:29\", \"created_by\": 1, \"updated_at\": \"2026-12-07 21:08:29\", \"claim_stage\": \"manager\", \"customer_id\": null, \"contact_name\": \"Maurizio\", \"converted_at\": null, \"owner_user_id\": null, \"claimed_by_name\": null, \"created_by_name\": \"系统管理员\", \"owner_user_name\": null}',NULL,'2026-12-07 13:08:29'),(219,'project','lead','1','update',1,'系统管理员','{\"id\": 1, \"phone\": \"\", \"intent\": \"Mr. Maurizio, an Italian national from Switzerland, is building his new house in Kampot. He will have three houses and plans to add solar power systems to them gradually. His requirements will grow step by step. One house was designed earlier, but he said at the end of November that it went over budget, so it is being redesigned now.\\n\\nHe prefers DEYE invertor\", \"remark\": null, \"source\": \"referral\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261207-0001\", \"store_id\": 3, \"telegram\": \"@y0mam4\", \"whatsapp\": null, \"lead_mode\": \"public\", \"claimed_at\": null, \"claimed_by\": null, \"created_at\": \"2026-12-07 21:08:29\", \"created_by\": 1, \"updated_at\": \"2026-12-07 21:08:29\", \"claim_stage\": \"manager\", \"customer_id\": null, \"contact_name\": \"Maurizio\", \"converted_at\": null, \"owner_user_id\": null, \"claimed_by_name\": null, \"created_by_name\": \"系统管理员\", \"owner_user_name\": null}','{\"id\": 1, \"phone\": null, \"intent\": \"Mr. Maurizio, an Italian national from Switzerland, is building his new house in Kampot. He will have three houses and plans to add solar power systems to them gradually. His requirements will grow step by step. One house was designed earlier, but he said at the end of November that it went over budget, so it is being redesigned now.\\n\\nHe prefers DEYE invertor\", \"remark\": null, \"source\": \"referral\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261207-0001\", \"store_id\": 3, \"telegram\": \"@y0mam4\", \"whatsapp\": null, \"lead_mode\": \"public\", \"claimed_at\": null, \"claimed_by\": null, \"created_at\": \"2026-12-07 21:08:29\", \"created_by\": 1, \"updated_at\": \"2026-12-07 21:08:56\", \"claim_stage\": \"claimed\", \"customer_id\": null, \"contact_name\": \"Maurizio\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": null, \"created_by_name\": \"系统管理员\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-07 13:08:56'),(220,'targets','store_monthly_target','1','create',14,'Zhang Mincan',NULL,'{\"id\": 1, \"status\": \"active\", \"store_id\": 3, \"created_at\": \"2026-12-08 01:08:33\", \"created_by\": 14, \"store_name\": \"SolarHub Kampot\", \"updated_at\": \"2026-12-08 01:08:33\", \"updated_by\": 14, \"season_type\": \"peak\", \"target_tier\": \"conservative\", \"target_month\": \"2026-12\", \"adjust_remark\": null, \"created_by_name\": \"Zhang Mincan\", \"updated_by_name\": \"Zhang Mincan\", \"valid_lead_target\": 10, \"season_coefficient\": \"1.00\", \"new_customer_target\": \"3.00\", \"converted_deal_target\": \"1.00\", \"baseline_conversion_rate\": \"30.00\"}',NULL,'2026-12-07 17:08:33'),(221,'targets','store_monthly_target','1','update',14,'Zhang Mincan','{\"id\": 1, \"status\": \"active\", \"store_id\": 3, \"created_at\": \"2026-12-08 01:08:33\", \"created_by\": 14, \"updated_at\": \"2026-12-08 01:08:33\", \"updated_by\": 14, \"season_type\": \"peak\", \"target_tier\": \"conservative\", \"target_month\": \"2026-12\", \"adjust_remark\": null, \"created_by_name\": \"Zhang Mincan\", \"updated_by_name\": \"Zhang Mincan\", \"valid_lead_target\": 10, \"season_coefficient\": \"1.00\", \"new_customer_target\": \"3.00\", \"converted_deal_target\": \"1.00\", \"baseline_conversion_rate\": \"30.00\"}','{\"id\": 1, \"status\": \"active\", \"store_id\": 3, \"created_at\": \"2026-12-08 01:08:33\", \"created_by\": 14, \"updated_at\": \"2026-12-08 01:09:53\", \"updated_by\": 14, \"season_type\": \"peak\", \"target_tier\": \"conservative\", \"target_month\": \"2026-12\", \"adjust_remark\": null, \"created_by_name\": \"Zhang Mincan\", \"updated_by_name\": \"Zhang Mincan\", \"valid_lead_target\": 12, \"season_coefficient\": \"1.00\", \"new_customer_target\": \"6.00\", \"converted_deal_target\": \"2.00\", \"baseline_conversion_rate\": \"33.00\"}',NULL,'2026-12-07 17:09:53'),(222,'targets','customer_conversion_rule','1','update',1,'系统管理员','{\"id\": 1, \"status\": \"active\", \"level_id\": 1, \"created_at\": \"2026-12-07 18:00:56\", \"level_name\": \"A级高价值重点客户\", \"updated_at\": \"2026-12-07 18:00:56\", \"deal_weight\": \"3.00\", \"customer_type\": \"commercial\", \"intent_weight\": \"3.00\"}','{\"id\": 1, \"status\": \"active\", \"level_id\": 1, \"created_at\": \"2026-12-07 18:00:56\", \"level_name\": \"A级高价值重点客户\", \"updated_at\": \"2026-12-08 09:23:50\", \"deal_weight\": \"1.00\", \"customer_type\": \"commercial\", \"intent_weight\": \"1.00\"}',NULL,'2026-12-08 01:23:50'),(223,'targets','staff_monthly_target','1','upsert',1,'系统管理员',NULL,'{\"id\": 1, \"user_id\": 13, \"store_id\": 3, \"created_at\": \"2026-12-08 09:25:00\", \"created_by\": 1, \"staff_name\": \"Ngorn Veth\", \"updated_at\": \"2026-12-08 09:25:00\", \"updated_by\": 1, \"target_month\": \"2026-12\", \"created_by_name\": \"系统管理员\", \"updated_by_name\": \"系统管理员\", \"valid_lead_target\": 10, \"new_customer_target\": \"5.00\", \"converted_deal_target\": \"1.00\"}',NULL,'2026-12-08 01:25:00'),(224,'targets','staff_monthly_target','2','upsert',1,'系统管理员',NULL,'{\"id\": 2, \"user_id\": 15, \"store_id\": 3, \"created_at\": \"2026-12-08 09:25:08\", \"created_by\": 1, \"staff_name\": \"Yib Thou\", \"updated_at\": \"2026-12-08 09:25:08\", \"updated_by\": 1, \"target_month\": \"2026-12\", \"created_by_name\": \"系统管理员\", \"updated_by_name\": \"系统管理员\", \"valid_lead_target\": 10, \"new_customer_target\": \"5.00\", \"converted_deal_target\": \"1.00\"}',NULL,'2026-12-08 01:25:08'),(225,'targets','store_monthly_target','1','update',1,'系统管理员','{\"id\": 1, \"status\": \"active\", \"store_id\": 3, \"created_at\": \"2026-12-08 01:08:33\", \"created_by\": 14, \"updated_at\": \"2026-12-08 01:09:53\", \"updated_by\": 14, \"season_type\": \"peak\", \"target_tier\": \"conservative\", \"target_month\": \"2026-12\", \"adjust_remark\": null, \"created_by_name\": \"Zhang Mincan\", \"updated_by_name\": \"Zhang Mincan\", \"valid_lead_target\": 12, \"season_coefficient\": \"1.00\", \"new_customer_target\": \"6.00\", \"converted_deal_target\": \"2.00\", \"baseline_conversion_rate\": \"33.00\"}','{\"id\": 1, \"status\": \"active\", \"store_id\": 3, \"created_at\": \"2026-12-08 01:08:33\", \"created_by\": 14, \"updated_at\": \"2026-12-08 09:25:43\", \"updated_by\": 1, \"season_type\": \"peak\", \"target_tier\": \"conservative\", \"target_month\": \"2026-12\", \"adjust_remark\": null, \"created_by_name\": \"Zhang Mincan\", \"updated_by_name\": \"系统管理员\", \"valid_lead_target\": 12, \"season_coefficient\": \"1.00\", \"new_customer_target\": \"8.00\", \"converted_deal_target\": \"2.00\", \"baseline_conversion_rate\": \"33.00\"}',NULL,'2026-12-08 01:25:43'),(226,'project','customer','14','delete_request',13,'Ngorn Veth','{\"id\": 14, \"code\": \"CUS0011\", \"name\": \"sandra\", \"email\": \"hjsdjdd\", \"phone\": \"+85512333333\", \"remark\": null, \"source\": \"referral\", \"wechat\": null, \"address\": \"kampot\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-02 17:07:28\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"reason\": \"testing\"}',NULL,'2026-12-08 03:37:37'),(227,'project','customer','2','delete_request',13,'Ngorn Veth','{\"id\": 2, \"code\": \"CUS0002\", \"name\": \"Sokong\", \"email\": null, \"phone\": \"081983022\", \"remark\": null, \"source\": \"store\", \"wechat\": null, \"address\": \"kampot\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-01 18:01:55\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-07 17:06:42\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"reason\": \"testing\"}',NULL,'2026-12-08 03:37:55'),(228,'project','lead','2','create',1,'系统管理员',NULL,'{\"id\": 2, \"phone\": \"\", \"intent\": \"The client want her cafe to be powered by solar system first which is phase one.\\nphase one approximately 10-15kW capacity of pv module;\\nphase two 5-10kW\", \"remark\": \"Tib Thou cousin\'s is a stakeholder of the cafe;\\nKer Virakyuth the structure engineer has been there with Michael and Veth;\", \"source\": \"referral\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261208-0001\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"public\", \"claimed_at\": null, \"claimed_by\": null, \"created_at\": \"2026-12-08 11:59:12\", \"created_by\": 1, \"updated_at\": \"2026-12-08 11:59:12\", \"claim_stage\": \"manager\", \"customer_id\": null, \"contact_name\": \"July Cafe\", \"converted_at\": null, \"owner_user_id\": null, \"claimed_by_name\": null, \"created_by_name\": \"系统管理员\", \"owner_user_name\": null}',NULL,'2026-12-08 03:59:12'),(229,'project','lead','2','claim',14,'Zhang Mincan','{\"claim_stage\": \"manager\", \"owner_user_id\": null}','{\"claim_stage\": \"clerk\", \"owner_user_id\": null}',NULL,'2026-12-08 06:20:38'),(230,'project','lead','2','claim_request',13,'Ngorn Veth',NULL,'{\"store_id\": 3, \"claim_request_id\": 1}',NULL,'2026-12-08 09:02:07'),(231,'project','lead_claim_request','1','approve',14,'Zhang Mincan','{\"status\": \"pending\"}','{\"status\": \"approved\", \"lead_id\": 2}',NULL,'2026-12-08 09:47:08'),(232,'project','lead','2','convert',13,'Ngorn Veth','{\"status\": \"new\"}','{\"status\": \"converted\", \"customer_id\": 17, \"customer_code\": \"CUS0014\"}',NULL,'2026-12-08 09:50:27'),(233,'project','customer','17','create',13,'Ngorn Veth',NULL,'{\"code\": \"CUS0014\", \"name\": \"July Cafe\", \"source\": \"lead\", \"lead_id\": 2}',NULL,'2026-12-08 09:50:27'),(234,'project','lead','1','convert',13,'Ngorn Veth','{\"status\": \"new\"}','{\"status\": \"converted\", \"customer_id\": 18, \"customer_code\": \"CUS0015\"}',NULL,'2026-12-08 09:53:09'),(235,'project','customer','18','create',13,'Ngorn Veth',NULL,'{\"code\": \"CUS0015\", \"name\": \"Maurizio\", \"source\": \"lead\", \"lead_id\": 1}',NULL,'2026-12-08 09:53:09'),(236,'project','customer','16','level_change_approve',14,'Zhang Mincan',NULL,'{\"level\": \"C级潜力普通客户\", \"remark\": null, \"status\": \"approved\", \"request_id\": 2}',NULL,'2026-12-08 10:16:42'),(237,'project','customer','14','delete_manager_approve',14,'Zhang Mincan',NULL,'{\"stage\": \"manager\", \"remark\": null, \"status\": \"pending_admin\", \"request_id\": 1}',NULL,'2026-12-08 10:16:44'),(238,'project','customer','2','delete_manager_approve',14,'Zhang Mincan',NULL,'{\"stage\": \"manager\", \"remark\": null, \"status\": \"pending_admin\", \"request_id\": 2}',NULL,'2026-12-08 10:16:47'),(239,'pdm','product','64','update',1,'系统管理员','{\"id\": 64, \"code\": \"PRD0141\", \"name\": \"CECEP CEC6-66E-710TDV Bifacial Module 710W\", \"spec\": \"710W monocrystalline bifacial double-glass, 132 cells (6×22) / efficiency 22.9% / 2384×1303×33/35 mm / bifaciality 70±5%\", \"unit\": \"pcs\", \"brand\": \"CECEP\", \"model\": \"CEC6-66E-710TDV\", \"status\": \"active\", \"name_en\": \"CECEP CEC6-66E-710TDV Bifacial Module 710W\", \"name_km\": null, \"category\": \"module\", \"spec_json\": {\"nmot\": \"42±2°C\", \"cable\": \"280 mm (customizable)\", \"cells\": 132, \"imp_a\": 17.36, \"isc_a\": 18.4, \"vmp_v\": 40.9, \"voc_v\": 49, \"packing\": \"33 pcs/pallet, 18 pallets/40HQ, 594 pcs/40HQ\", \"power_w\": 710, \"width_mm\": 1303, \"cell_type\": \"210×105mm monocrystalline silicon solar cells\", \"height_mm\": 2384, \"weight_kg\": 38.3, \"efficiency\": 22.9, \"bifaciality\": \"70±5%\", \"cell_layout\": \"6×22\", \"front_glass\": \"2.0 mm low-iron tempered glass with high light transmittance\", \"junction_box\": \"IP68\", \"thickness_mm\": \"33/35\", \"mounting_hole\": \"400×1264, 790×1264, 1400×1264 mm\", \"operating_temp\": \"-40~+85°C\", \"temp_coeff_isc\": \"0.045%/°C\", \"temp_coeff_voc\": \"-0.25%/°C\", \"test_condition\": \"STC (25°C, AM1.5, 1000W/m²)\", \"max_series_fuse\": \"25A\", \"power_tolerance\": \"0/+5W\", \"temp_coeff_pmax\": \"-0.30%/°C\", \"max_system_voltage\": \"1500V DC\", \"bifacial_gain_reference\": \"Reference 700W model: +5% 735W, +10% 770W, +15% 805W, +20% 840W, +25% 875W\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-07 15:08:34\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-07 15:18:11\", \"supplier_id\": 6, \"product_type\": \"material\"}','{\"id\": 64, \"code\": \"PRD0141\", \"name\": \"CECEP CEC6-66E-710TDV Bifacial Module 710W\", \"spec\": \"710W monocrystalline bifacial double-glass, 132 cells (6×22) / efficiency 22.9% / 2384×1303×33/35 mm / bifaciality 70±5%\", \"unit\": \"pcs\", \"brand\": \"CECEP\", \"model\": \"CEC6-66E-710TDV\", \"status\": \"active\", \"name_en\": \"CECEP CEC6-66E-710TDV Bifacial Module 710W\", \"name_km\": null, \"category\": \"module\", \"spec_json\": {\"nmot\": \"42±2°C\", \"cable\": \"280 mm (customizable)\", \"cells\": 132, \"imp_a\": 17.36, \"isc_a\": 18.4, \"vmp_v\": 40.9, \"voc_v\": 49, \"packing\": \"33 pcs/pallet, 18 pallets/40HQ, 594 pcs/40HQ\", \"power_w\": 710, \"width_mm\": 1303, \"cell_type\": \"210×105mm monocrystalline silicon solar cells\", \"height_mm\": 2384, \"weight_kg\": 38.3, \"efficiency\": 22.9, \"bifaciality\": \"70±5%\", \"cell_layout\": \"6×22\", \"front_glass\": \"2.0 mm low-iron tempered glass with high light transmittance\", \"junction_box\": \"IP68\", \"thickness_mm\": null, \"mounting_hole\": \"400×1264, 790×1264, 1400×1264 mm\", \"operating_temp\": \"-40~+85°C\", \"temp_coeff_isc\": \"0.045%/°C\", \"temp_coeff_voc\": \"-0.25%/°C\", \"test_condition\": \"STC (25°C, AM1.5, 1000W/m²)\", \"max_series_fuse\": \"25A\", \"power_tolerance\": \"0/+5W\", \"temp_coeff_pmax\": \"-0.30%/°C\", \"max_system_voltage\": \"1500V DC\", \"bifacial_gain_reference\": \"Reference 700W model: +5% 735W, +10% 770W, +15% 805W, +20% 840W, +25% 875W\"}, \"cost_price\": \"89.00\", \"created_at\": \"2026-12-07 15:08:34\", \"sale_price\": \"127.14\", \"updated_at\": \"2026-12-08 18:18:45\", \"supplier_id\": 6, \"product_type\": \"material\"}',NULL,'2026-12-08 10:18:45'),(240,'pdm','product','51','update',1,'系统管理员','{\"id\": 51, \"code\": \"PRD0128\", \"name\": \"Felicity IVAM6048P1G1 Off-Grid Inverter 6kW\", \"spec\": \"6 kW off-grid inverter / 48 V / dual MPPT / 9600 W PV input / IP65\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"IVAM6048P1G1\", \"status\": \"active\", \"name_en\": \"Felicity IVAM6048P1G1 Off-Grid Inverter 6kW\", \"name_km\": null, \"category\": \"inverter\", \"spec_json\": {\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"Performance mode <50 dB; low-noise mode <46 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 12 units\", \"rated_kw\": 6, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"435×320×183 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 1+1\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 13.3, \"peak_power_va\": 12000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 1, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 9600, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"572×462×310 mm\", \"grid_input_current\": \"35A\", \"max_charge_current\": \"135A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"9600W\", \"max_pv_access_power\": \"12000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"20A+20A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.1A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"135A\", \"rated_power_battery_w\": 6000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"35A\", \"mppt_best_voltage_range\": \"300-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"27A+27A\", \"max_battery_charge_input_power\": \"6000W\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-07 15:08:29\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-07 15:18:11\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 51, \"code\": \"PRD0128\", \"name\": \"Felicity IVAM6048P1G1 Off-Grid Inverter 6kW\", \"spec\": \"6 kW off-grid inverter / 48 V / dual MPPT / 9600 W PV input / IP65\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"IVAM6048P1G1\", \"status\": \"active\", \"name_en\": \"Felicity IVAM6048P1G1 Off-Grid Inverter 6kW\", \"name_km\": null, \"category\": \"inverter\", \"spec_json\": {\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"Performance mode <50 dB; low-noise mode <46 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 12 units\", \"rated_kw\": 6, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"435×320×183 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 1+1\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 13.3, \"peak_power_va\": 12000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 1, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 9600, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"572×462×310 mm\", \"grid_input_current\": \"35A\", \"max_charge_current\": \"135A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"9600W\", \"max_pv_access_power\": \"12000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"20A+20A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.1A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"135A\", \"rated_power_battery_w\": 6000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"35A\", \"mppt_best_voltage_range\": \"300-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"27A+27A\", \"max_battery_charge_input_power\": \"6000W\"}, \"cost_price\": \"530.00\", \"created_at\": \"2026-12-07 15:08:29\", \"sale_price\": \"757.14\", \"updated_at\": \"2026-12-08 18:22:31\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-08 10:22:31'),(241,'pdm','product','52','update',1,'系统管理员','{\"id\": 52, \"code\": \"PRD0129\", \"name\": \"Felicity IVAM8048P1G1 Off-Grid Inverter 8kW\", \"spec\": \"8 kW off-grid inverter / 48 V / dual MPPT / 12800 W PV input / IP65\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"IVAM8048P1G1\", \"status\": \"active\", \"name_en\": \"Felicity IVAM8048P1G1 Off-Grid Inverter 8kW\", \"name_km\": null, \"category\": \"inverter\", \"spec_json\": {\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"Performance mode <50 dB; low-noise mode <46 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 12 units\", \"rated_kw\": 8, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"456.5×363×183.2 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 2+2\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 14.5, \"peak_power_va\": 16000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 1, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"gross_weight_kg\": 17.5, \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 12800, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"552×447×270 mm\", \"grid_input_current\": \"50A\", \"max_charge_current\": \"190A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"12800W\", \"max_pv_access_power\": \"16000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"27A+27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"34.8A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"190A\", \"rated_power_battery_w\": 8000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"50A\", \"mppt_best_voltage_range\": \"200-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"40A+40A\", \"max_battery_charge_input_power\": \"8000W\"}, \"cost_price\": \"0.00\", \"created_at\": \"2026-12-07 15:08:30\", \"sale_price\": \"0.00\", \"updated_at\": \"2026-12-07 15:18:11\", \"supplier_id\": 4, \"product_type\": \"material\"}','{\"id\": 52, \"code\": \"PRD0129\", \"name\": \"Felicity IVAM8048P1G1 Off-Grid Inverter 8kW\", \"spec\": \"8 kW off-grid inverter / 48 V / dual MPPT / 12800 W PV input / IP65\", \"unit\": \"pcs\", \"brand\": \"Felicity\", \"model\": \"IVAM8048P1G1\", \"status\": \"active\", \"name_en\": \"Felicity IVAM8048P1G1 Off-Grid Inverter 8kW\", \"name_km\": null, \"category\": \"inverter\", \"spec_json\": {\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"Performance mode <50 dB; low-noise mode <46 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 12 units\", \"rated_kw\": 8, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"456.5×363×183.2 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 2+2\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 14.5, \"peak_power_va\": 16000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 1, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"gross_weight_kg\": 17.5, \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 12800, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"552×447×270 mm\", \"grid_input_current\": \"50A\", \"max_charge_current\": \"190A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"12800W\", \"max_pv_access_power\": \"16000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"27A+27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"34.8A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"190A\", \"rated_power_battery_w\": 8000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"50A\", \"mppt_best_voltage_range\": \"200-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"40A+40A\", \"max_battery_charge_input_power\": \"8000W\"}, \"cost_price\": \"720.00\", \"created_at\": \"2026-12-07 15:08:30\", \"sale_price\": \"1028.57\", \"updated_at\": \"2026-12-08 18:22:56\", \"supplier_id\": 4, \"product_type\": \"material\"}',NULL,'2026-12-08 10:22:56'),(242,'auth','user','21','create',1,'系统管理员',NULL,'{\"id\": 21, \"name\": \"Ker Virakyuth\", \"role\": \"structural_engineer\", \"email\": \"ker.virakyuth@heitu.tech\", \"phone\": null, \"status\": \"active\", \"store_id\": null, \"username\": \"ker.virakyuth\", \"created_at\": \"2026-12-08 18:28:38\", \"updated_at\": \"2026-12-08 18:28:38\", \"last_login_at\": null}',NULL,'2026-12-08 10:28:38'),(243,'auth','user','21','update',1,'系统管理员','{\"id\": 21, \"name\": \"Ker Virakyuth\", \"role\": \"structural_engineer\", \"email\": \"ker.virakyuth@heitu.tech\", \"phone\": null, \"status\": \"active\", \"store_id\": null, \"username\": \"ker.virakyuth\", \"created_at\": \"2026-12-08 18:28:38\", \"updated_at\": \"2026-12-08 18:28:38\", \"last_login_at\": null}','{\"id\": 21, \"name\": \"Ker Virakyuth\", \"role\": \"structural_engineer\", \"email\": \"ker.virakyuth@heitu.tech\", \"phone\": null, \"status\": \"active\", \"store_id\": null, \"username\": \"ker.virakyuth\", \"created_at\": \"2026-12-08 18:28:38\", \"updated_at\": \"2026-12-08 18:28:38\", \"last_login_at\": null}',NULL,'2026-12-08 10:33:23'),(244,'project','customer','19','create',13,'Ngorn Veth',NULL,'{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-09 03:47:38'),(245,'project','lead','3','create',13,'Ngorn Veth',NULL,'{\"id\": 3, \"phone\": \"\", \"intent\": \"he said he might install solar ,he wants to wait a few more months , he has a house and he has 2 Air Conditioner.\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0001\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 11:47:39\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"updated_at\": \"2026-12-09 11:47:38\", \"claim_stage\": \"claimed\", \"customer_id\": 19, \"contact_name\": \"Mr.Michell\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-09 03:47:38'),(246,'project','customer','20','create',13,'Ngorn Veth',NULL,'{\"id\": 20, \"code\": \"CUS0017\", \"name\": \"nanny next store to T&Y\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 12:25:08\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-09 04:25:08'),(247,'project','lead','4','create',13,'Ngorn Veth',NULL,'{\"id\": 4, \"phone\": \"\", \"intent\": \"potentially install if the price range is good\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0002\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 12:25:08\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"updated_at\": \"2026-12-09 12:25:08\", \"claim_stage\": \"claimed\", \"customer_id\": 20, \"contact_name\": \"nanny next store to T&Y\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-09 04:25:08'),(248,'project','customer','19','level_change_request',13,'Ngorn Veth','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 3, \"customer_level_name\": \"C级潜力普通客户\"}',NULL,'2026-12-09 06:24:15'),(249,'project','customer','19','update',13,'Ngorn Veth','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-09 06:24:15'),(250,'project','customer','20','level_change_request',13,'Ngorn Veth','{\"id\": 20, \"code\": \"CUS0017\", \"name\": \"nanny next store to T&Y\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 12:25:08\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 3, \"customer_level_name\": \"C级潜力普通客户\"}',NULL,'2026-12-09 06:24:39'),(251,'project','customer','20','update',13,'Ngorn Veth','{\"id\": 20, \"code\": \"CUS0017\", \"name\": \"nanny next store to T&Y\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 12:25:08\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 20, \"code\": \"CUS0017\", \"name\": \"nanny next store to T&Y\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 12:25:08\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-09 06:24:39'),(252,'project','customer','21','create',13,'Ngorn Veth',NULL,'{\"id\": 21, \"code\": \"CUS0018\", \"name\": \"Thierry dudouet\", \"email\": null, \"phone\": \"+855966485787\", \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 16:58:27\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-09 08:58:27'),(253,'project','lead','5','create',13,'Ngorn Veth',NULL,'{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Inverter installation\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"updated_at\": \"2026-12-09 16:58:27\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"contact_name\": \"Thierry dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-09 08:58:27'),(254,'project','customer','21','level_change_request',13,'Ngorn Veth','{\"id\": 21, \"code\": \"CUS0018\", \"name\": \"Thierry dudouet\", \"email\": null, \"phone\": \"+855966485787\", \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 16:58:27\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 4, \"customer_level_name\": \"D级低价值/风险客户\"}',NULL,'2026-12-09 08:58:51'),(255,'project','customer','21','update',13,'Ngorn Veth','{\"id\": 21, \"code\": \"CUS0018\", \"name\": \"Thierry dudouet\", \"email\": null, \"phone\": \"+855966485787\", \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 16:58:27\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 21, \"code\": \"CUS0018\", \"name\": \"Thierry dudouet\", \"email\": null, \"phone\": \"+855966485787\", \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 16:58:27\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-09 08:58:51'),(256,'project','lead','5','update',13,'Ngorn Veth','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Inverter installation\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"updated_at\": \"2026-12-09 16:58:27\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"contact_name\": \"Thierry dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"updated_at\": \"2026-12-10 13:03:15\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"contact_name\": \"Thierry dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-10 05:03:15'),(257,'project','customer','17','update',13,'Ngorn Veth','{\"id\": 17, \"code\": \"CUS0014\", \"name\": \"July Cafe\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-08 17:50:27\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-08 17:50:27\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": 2, \"customer_level_name\": \"B级标准优质客户\"}','{\"id\": 17, \"code\": \"CUS0014\", \"name\": \"July Cafe\", \"email\": null, \"phone\": null, \"remark\": \"under current survey from Yuth and not yet confirm about the structural design\", \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-08 17:50:27\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-10 13:05:39\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": 2, \"customer_level_name\": \"B级标准优质客户\"}',NULL,'2026-12-10 05:05:39'),(258,'project','lead','5','update',13,'Ngorn Veth','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"updated_at\": \"2026-12-10 13:03:15\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"contact_name\": \"Thierry dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool next year\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"updated_at\": \"2026-12-11 09:33:23\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"contact_name\": \"Thierry dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-11 01:33:23'),(259,'project','customer','19','level_change_request',13,'Ngorn Veth','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 4, \"customer_level_name\": \"D级低价值/风险客户\"}',NULL,'2026-12-11 01:34:12'),(260,'project','customer','19','update',13,'Ngorn Veth','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-11 01:34:12'),(261,'project','customer','19','level_change_request',13,'Ngorn Veth','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"customer_level_id\": 3, \"customer_level_name\": \"C级潜力普通客户\"}',NULL,'2026-12-11 01:34:37'),(262,'project','customer','19','update',13,'Ngorn Veth','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 19, \"code\": \"CUS0016\", \"name\": \"Mr.Michell\", \"email\": null, \"phone\": null, \"remark\": null, \"source\": \"lead\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"created_at\": \"2026-12-09 11:47:38\", \"created_by\": 13, \"risk_level\": null, \"updated_at\": \"2026-12-09 11:47:38\", \"score_scale\": null, \"total_score\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_difficulty\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-11 01:34:37'),(263,'project','customer','19','level_change_approve',14,'Zhang Mincan',NULL,'{\"level\": \"C级潜力普通客户\", \"remark\": null, \"status\": \"approved\", \"request_id\": 3}',NULL,'2026-12-11 11:03:52'),(264,'project','customer','21','level_change_approve',14,'Zhang Mincan',NULL,'{\"level\": \"D级低价值/风险客户\", \"remark\": null, \"status\": \"approved\", \"request_id\": 5}',NULL,'2026-12-11 11:03:56'),(265,'project','customer','20','level_change_approve',14,'Zhang Mincan',NULL,'{\"level\": \"C级潜力普通客户\", \"remark\": null, \"status\": \"approved\", \"request_id\": 4}',NULL,'2026-12-11 11:03:59'),(266,'project','prospect','2','update',1,'系统管理员','{\"id\": 2, \"name\": \"July Cafe\", \"email\": null, \"phone\": null, \"source\": \"referral\", \"status\": \"won\", \"won_at\": \"2026-12-08 17:50:27\", \"lead_id\": 2, \"lost_at\": null, \"store_id\": 3, \"created_at\": \"2026-12-08 17:50:27\", \"created_by\": 1, \"updated_at\": \"2026-12-11 12:07:23\", \"won_amount\": \"0.00\", \"customer_id\": 17, \"lost_reason\": null, \"prospect_no\": \"PR000002\", \"qualified_at\": \"2026-12-08 17:50:27\", \"owner_user_id\": 13, \"quoted_amount\": \"0.00\", \"on_hold_reason\": null, \"created_by_name\": \"系统管理员\", \"expected_amount\": \"0.00\", \"owner_user_name\": \"Ngorn Veth\"}','{\"id\": 2, \"name\": \"July Cafe\", \"email\": null, \"phone\": null, \"source\": \"referral\", \"status\": \"in_progress\", \"won_at\": \"2026-12-08 17:50:27\", \"lead_id\": 2, \"lost_at\": null, \"store_id\": 3, \"created_at\": \"2026-12-08 17:50:27\", \"created_by\": 1, \"updated_at\": \"2026-12-13 16:51:58\", \"won_amount\": \"0.00\", \"customer_id\": 17, \"lost_reason\": null, \"prospect_no\": \"PR000002\", \"qualified_at\": \"2026-12-08 17:50:27\", \"owner_user_id\": 13, \"quoted_amount\": \"0.00\", \"on_hold_reason\": null, \"created_by_name\": \"系统管理员\", \"expected_amount\": \"0.00\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-13 08:51:58'),(267,'project','prospect','1','update',1,'系统管理员','{\"id\": 1, \"name\": \"Maurizio\", \"email\": null, \"phone\": null, \"source\": \"referral\", \"status\": \"won\", \"won_at\": \"2026-12-08 17:53:09\", \"lead_id\": 1, \"lost_at\": null, \"store_id\": 3, \"created_at\": \"2026-12-08 17:53:09\", \"created_by\": 1, \"updated_at\": \"2026-12-11 12:07:23\", \"won_amount\": \"0.00\", \"customer_id\": 18, \"lost_reason\": null, \"prospect_no\": \"PR000001\", \"qualified_at\": \"2026-12-08 17:53:09\", \"owner_user_id\": 13, \"quoted_amount\": \"0.00\", \"on_hold_reason\": null, \"created_by_name\": \"系统管理员\", \"expected_amount\": \"0.00\", \"owner_user_name\": \"Ngorn Veth\"}','{\"id\": 1, \"name\": \"Maurizio\", \"email\": null, \"phone\": null, \"source\": \"referral\", \"status\": \"in_progress\", \"won_at\": \"2026-12-08 17:53:09\", \"lead_id\": 1, \"lost_at\": null, \"store_id\": 3, \"created_at\": \"2026-12-08 17:53:09\", \"created_by\": 1, \"updated_at\": \"2026-12-13 16:52:04\", \"won_amount\": \"0.00\", \"customer_id\": 18, \"lost_reason\": null, \"prospect_no\": \"PR000001\", \"qualified_at\": \"2026-12-08 17:53:09\", \"owner_user_id\": 13, \"quoted_amount\": \"0.00\", \"on_hold_reason\": null, \"created_by_name\": \"系统管理员\", \"expected_amount\": \"0.00\", \"owner_user_name\": \"Ngorn Veth\"}',NULL,'2026-12-13 08:52:04'),(268,'project','customer','22','create',15,'Yib Thou',NULL,'{\"id\": 22, \"code\": \"CUS0019\", \"name\": \"Xxx\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+85566666666\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-14 03:36:17\", \"created_by\": 15, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-14 03:36:17\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-14 03:36:17\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-13 19:36:17'),(269,'project','lead','6','create',15,'Yib Thou',NULL,'{\"id\": 6, \"phone\": \"+85566666666\", \"intent\": null, \"remark\": null, \"source\": \"referral\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261214-0001\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-14 03:36:18\", \"claimed_by\": 15, \"created_at\": \"2026-12-14 03:36:17\", \"created_by\": 15, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-14 03:36:17\", \"claim_stage\": \"claimed\", \"customer_id\": 22, \"quiz_budget\": null, \"contact_name\": \"Xxx\", \"converted_at\": null, \"owner_user_id\": 15, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Yib Thou\", \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-13 19:36:17'),(270,'project','customer','23','create',15,'Yib Thou',NULL,'{\"id\": 23, \"code\": \"CUS0020\", \"name\": \"abc\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855123456\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"pending_installation\", \"wechat\": \"hhhhhh\", \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-14 11:09:33\", \"created_by\": 15, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-14 11:09:33\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-14 11:09:33\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-14 03:09:33'),(271,'project','lead','7','create',15,'Yib Thou',NULL,'{\"id\": 7, \"phone\": \"+855123456\", \"intent\": null, \"remark\": null, \"source\": \"store_visit\", \"status\": \"new\", \"wechat\": \"hhhhhh\", \"lead_no\": \"LD20261214-0002\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-14 11:09:33\", \"claimed_by\": 15, \"created_at\": \"2026-12-14 11:09:33\", \"created_by\": 15, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-14 11:09:33\", \"claim_stage\": \"claimed\", \"customer_id\": 23, \"quiz_budget\": null, \"contact_name\": \"abc\", \"converted_at\": null, \"owner_user_id\": 15, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Yib Thou\", \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"provider_user_id\": 15, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Yib Thou\", \"customer_level_name\": null}',NULL,'2026-12-14 03:09:33'),(272,'project','prospect','2','update_quiz',13,'Ngorn Veth',NULL,'{\"level_id\": 3, \"level_name\": \"C级潜力普通客户\", \"quiz_total\": 40}',NULL,'2026-12-14 03:17:04'),(273,'project','prospect','2','update_quiz',13,'Ngorn Veth',NULL,'{\"level_id\": 2, \"level_name\": \"B级标准优质客户\", \"quiz_total\": 70}',NULL,'2026-12-14 09:44:14'),(366,'project','lead','5','update',1,'系统管理员','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool next year\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-14 04:23:38\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"quiz_budget\": null, \"contact_name\": \"Thierry dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool next year\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-15 16:45:57\", \"claim_stage\": \"claimed\", \"customer_id\": null, \"quiz_budget\": null, \"contact_name\": \"Thierry Dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}',NULL,'2026-12-15 08:45:57'),(367,'project','customer','21','update',1,'系统管理员','{\"id\": 21, \"code\": \"CUS0018\", \"name\": \"Thierry dudouet\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855966485787\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"active\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-13 23:06:33\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-13 23:06:33\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": 4, \"customer_level_name\": \"D级低价值/风险客户\"}','{\"id\": 21, \"code\": \"CUS0018\", \"name\": \"Thierry Dudouet\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855966485787\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"active\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-15 16:46:07\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-13 23:06:33\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": 4, \"customer_level_name\": \"D级低价值/风险客户\"}',NULL,'2026-12-15 08:46:07'),(368,'project','lead','5','update',1,'系统管理员','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool next year\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-15 16:45:57\", \"claim_stage\": \"claimed\", \"customer_id\": null, \"quiz_budget\": null, \"contact_name\": \"Thierry Dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}','{\"id\": 5, \"phone\": \"+855966485787\", \"intent\": \"Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool next year\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261209-0003\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 16:58:27\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 16:58:27\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-15 16:47:12\", \"claim_stage\": \"claimed\", \"customer_id\": 21, \"quiz_budget\": null, \"contact_name\": \"Thierry Dudouet\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}',NULL,'2026-12-15 08:47:12'),(369,'project','lead','4','update',1,'系统管理员','{\"id\": 4, \"phone\": null, \"intent\": \"potentially install if the price range is good\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261209-0002\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 12:25:08\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-14 04:23:38\", \"claim_stage\": \"claimed\", \"customer_id\": 20, \"quiz_budget\": null, \"contact_name\": \"nanny next store to T&Y\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}','{\"id\": 4, \"phone\": null, \"intent\": \"potentially install if the price range is good\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261209-0002\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-09 12:25:08\", \"claimed_by\": 13, \"created_at\": \"2026-12-09 12:25:08\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-14 04:23:38\", \"claim_stage\": \"claimed\", \"customer_id\": 20, \"quiz_budget\": null, \"contact_name\": \"nanny next store to T&Y\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}',NULL,'2026-12-15 08:48:00'),(370,'project','lead','2','transfer',1,'系统管理员','{\"owner_user_id\": 13, \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 1, \"provider_user_name\": \"系统管理员\"}','{\"reason\": null, \"owner_user_id\": 15, \"owner_user_name\": \"Yib Thou\", \"provider_user_id\": 15, \"provider_user_name\": \"Yib Thou\"}',NULL,'2026-12-15 08:49:02'),(371,'project','lead','1','transfer',1,'系统管理员','{\"owner_user_id\": 13, \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 1, \"provider_user_name\": \"系统管理员\"}','{\"reason\": null, \"owner_user_id\": 13, \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 14, \"provider_user_name\": \"Zhang Mincan\"}',NULL,'2026-12-15 08:49:16'),(372,'project','lead','5','transfer',1,'系统管理员','{\"owner_user_id\": 13, \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"provider_user_name\": \"Ngorn Veth\"}','{\"reason\": null, \"owner_user_id\": 13, \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 14, \"provider_user_name\": \"Zhang Mincan\"}',NULL,'2026-12-15 08:49:26'),(391,'auth','user','36','create',1,'系统管理员',NULL,'{\"id\": 36, \"name\": \"Zhang Xiaoxing\", \"role\": \"warehouse\", \"email\": \"zhang.xiaoxing@heitu.tech\", \"phone\": \"+85569503487\", \"status\": \"active\", \"store_id\": null, \"username\": \"zhang.xiaoxing\", \"store_ids\": [], \"created_at\": \"2026-12-15 17:44:52\", \"updated_at\": \"2026-12-15 17:44:52\", \"last_login_at\": null}',NULL,'2026-12-15 09:44:52'),(392,'auth','user','15','update',1,'系统管理员','{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+855093938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"tib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-12-15 17:00:07\", \"last_login_at\": \"2026-12-15 17:00:07\"}','{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+855093938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"tib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-12-15 17:00:07\", \"last_login_at\": \"2026-12-15 17:00:07\"}',NULL,'2026-12-15 09:46:12'),(393,'auth','user','13','update',1,'系统管理员','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+855081983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-12-15 16:56:55\", \"last_login_at\": \"2026-12-15 16:56:55\"}','{\"id\": 13, \"name\": \"Ngorn Veth\", \"role\": \"store_clerk\", \"email\": \"ngorn.veth@heitu.tech\", \"phone\": \"+855081983022\", \"status\": \"active\", \"store_id\": 3, \"username\": \"ngorn.veth\", \"created_at\": \"2026-11-30 16:08:45\", \"updated_at\": \"2026-12-15 16:56:55\", \"last_login_at\": \"2026-12-15 16:56:55\"}',NULL,'2026-12-15 09:46:17'),(394,'inventory','stock','3:24','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 5}',NULL,'2026-12-15 09:49:09'),(395,'inventory','stock','3:29','in',38,'E2E Stock WH','{\"qty\": 0}','{\"qty\": 20}',NULL,'2026-12-15 09:49:09'),(397,'inventory','stock','3:32','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:49:13'),(398,'inventory','stock','3:34','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:49:13'),(399,'inventory','stock','3:35','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:49:14'),(400,'project','customer','32','create',39,'E2E Stock Clerk',NULL,'{\"id\": 32, \"code\": \"CUS0028\", \"name\": \"E2E_S Retail\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855900009010\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-15 17:49:18\", \"created_by\": 39, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-15 17:49:18\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 39, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"E2E Stock Clerk\", \"owner_user_name\": \"E2E Stock Clerk\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-15 17:49:18\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-15 09:49:18'),(401,'finance','receipt','14','create',39,'E2E Stock Clerk',NULL,'{\"amount\": 4645.94, \"receipt_no\": \"RC20261215-0006\", \"receivable_id\": 16}',NULL,'2026-12-15 09:49:18'),(402,'sales','sales_order','15','create',39,'E2E Stock Clerk',NULL,'{\"order_no\": \"SO20261215-0005\", \"total_amount\": 4645.94, \"deposit_amount\": 4645.94}',NULL,'2026-12-15 09:49:18'),(404,'inventory','stock','3:24','in',37,'E2E Stock Admin','{\"qty\": 4}','{\"qty\": 9}',NULL,'2026-12-15 09:50:58'),(405,'inventory','stock','3:29','in',38,'E2E Stock WH','{\"qty\": 4}','{\"qty\": 24}',NULL,'2026-12-15 09:50:59'),(406,'project','customer','34','create',39,'E2E Stock Clerk',NULL,'{\"id\": 34, \"code\": \"CUS0029\", \"name\": \"E2E_S Retail\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855900009010\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-15 17:51:02\", \"created_by\": 39, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-15 17:51:02\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 39, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"E2E Stock Clerk\", \"owner_user_name\": \"E2E Stock Clerk\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-15 17:51:02\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-15 09:51:02'),(407,'finance','receipt','15','create',39,'E2E Stock Clerk',NULL,'{\"amount\": 4645.94, \"receipt_no\": \"RC20261215-0007\", \"receivable_id\": 17}',NULL,'2026-12-15 09:51:02'),(408,'sales','sales_order','17','create',39,'E2E Stock Clerk',NULL,'{\"order_no\": \"SO20261215-0006\", \"total_amount\": 4645.94, \"deposit_amount\": 4645.94}',NULL,'2026-12-15 09:51:02'),(409,'inventory','stock','3:32','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:51:03'),(410,'inventory','stock','3:34','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:51:03'),(411,'inventory','stock','3:35','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:51:04'),(414,'inventory','stock','3:24','in',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 5}',NULL,'2026-12-15 09:52:54'),(415,'inventory','stock','3:29','in',38,'E2E Stock WH','{\"qty\": 0}','{\"qty\": 20}',NULL,'2026-12-15 09:52:55'),(416,'inventory','stock','3:24','adjust',37,'E2E Stock Admin','{\"qty\": 5}','{\"qty\": 5}',NULL,'2026-12-15 09:52:57'),(417,'inventory','stock','3:29','adjust',37,'E2E Stock Admin','{\"qty\": 20}','{\"qty\": 20}',NULL,'2026-12-15 09:52:58'),(418,'inventory','stock','3:32','adjust',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:52:58'),(419,'inventory','stock','3:34','adjust',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:52:59'),(420,'inventory','stock','3:35','adjust',37,'E2E Stock Admin','{\"qty\": 0}','{\"qty\": 2}',NULL,'2026-12-15 09:53:00'),(421,'project','customer','37','create',39,'E2E Stock Clerk',NULL,'{\"id\": 37, \"code\": \"CUS0030\", \"name\": \"E2E_S Retail\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855900009010\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-15 17:53:01\", \"created_by\": 39, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-15 17:53:01\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 39, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"E2E Stock Clerk\", \"owner_user_name\": \"E2E Stock Clerk\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-15 17:53:01\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-15 09:53:01'),(422,'finance','receipt','16','create',39,'E2E Stock Clerk',NULL,'{\"amount\": 4645.94, \"receipt_no\": \"RC20261215-0008\", \"receivable_id\": 18}',NULL,'2026-12-15 09:53:01'),(423,'sales','sales_order','20','create',39,'E2E Stock Clerk',NULL,'{\"order_no\": \"SO20261215-0007\", \"total_amount\": 4645.94, \"deposit_amount\": 4645.94}',NULL,'2026-12-15 09:53:01'),(424,'inventory','stock','3:24','adjust',37,'E2E Stock Admin','{\"qty\": 4}','{\"qty\": 5}',NULL,'2026-12-15 09:53:02'),(425,'inventory','stock','3:29','adjust',37,'E2E Stock Admin','{\"qty\": 4}','{\"qty\": 20}',NULL,'2026-12-15 09:53:03'),(426,'inventory','stock','3:32','adjust',37,'E2E Stock Admin','{\"qty\": 1}','{\"qty\": 2}',NULL,'2026-12-15 09:53:03'),(427,'inventory','stock','3:34','adjust',37,'E2E Stock Admin','{\"qty\": 1}','{\"qty\": 2}',NULL,'2026-12-15 09:53:04'),(428,'inventory','stock','3:35','adjust',37,'E2E Stock Admin','{\"qty\": 1}','{\"qty\": 2}',NULL,'2026-12-15 09:53:04'),(429,'project','customer','38','create',39,'E2E Stock Clerk',NULL,'{\"id\": 38, \"code\": \"CUS0031\", \"name\": \"E2E_S Retail\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855900009010\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-15 17:53:08\", \"created_by\": 39, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-15 17:53:08\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 39, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"E2E Stock Clerk\", \"owner_user_name\": \"E2E Stock Clerk\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-15 17:53:08\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-15 09:53:08'),(430,'finance','receipt','17','create',39,'E2E Stock Clerk',NULL,'{\"amount\": 4645.94, \"receipt_no\": \"RC20261215-0009\", \"receivable_id\": 19}',NULL,'2026-12-15 09:53:08'),(431,'sales','sales_order','21','create',39,'E2E Stock Clerk',NULL,'{\"order_no\": \"SO20261215-0008\", \"total_amount\": 4645.94, \"deposit_amount\": 4645.94}',NULL,'2026-12-15 09:53:08'),(433,'sales','sales_order','21','cancel',39,'E2E Stock Clerk','{\"status\": \"draft\"}','{\"status\": \"cancelled\"}',NULL,'2026-12-15 09:53:15'),(435,'project','customer','41','create',41,'E2E HO A',NULL,'{\"id\": 41, \"code\": \"CUS0032\", \"name\": \"E2E_HO Customer\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855900009040\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-15 17:59:35\", \"created_by\": 41, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-15 17:59:35\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 41, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"E2E HO A\", \"owner_user_name\": \"E2E HO A\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-15 17:59:35\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-15 09:59:35'),(436,'project','lead','9','create',41,'E2E HO A',NULL,'{\"id\": 9, \"phone\": \"+855900009041\", \"intent\": \"E2E 离职移交验证\", \"remark\": null, \"source\": \"store_visit\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261215-0002\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-15 17:59:36\", \"claimed_by\": 41, \"created_at\": \"2026-12-15 17:59:35\", \"created_by\": 41, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-15 17:59:35\", \"claim_stage\": \"claimed\", \"customer_id\": null, \"quiz_budget\": null, \"contact_name\": \"E2E_HO Lead\", \"converted_at\": null, \"owner_user_id\": 41, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"E2E HO A\", \"created_by_name\": \"E2E HO A\", \"owner_user_name\": \"E2E HO A\", \"provider_user_id\": 41, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"E2E HO A\", \"customer_level_name\": null}',NULL,'2026-12-15 09:59:35'),(437,'project','user_handover','41','transfer',40,'E2E HO Admin','{\"from_user_id\": 41, \"from_user_name\": \"E2E HO A\"}','{\"leads\": 1, \"customers\": 1, \"prospects\": 0, \"to_user_id\": 42, \"to_user_name\": \"E2E HO B\"}',NULL,'2026-12-15 09:59:38'),(438,'project','project','11','cancel',1,'系统管理员','{\"status\": \"created\"}','{\"reason\": null, \"status\": \"cancelled\"}',NULL,'2026-12-15 12:08:52'),(439,'auth','user','15','update',1,'系统管理员','{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+855093938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"tib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-12-15 22:20:14\", \"last_login_at\": \"2026-12-15 22:20:14\"}','{\"id\": 15, \"name\": \"Yib Thou\", \"role\": \"store_clerk\", \"email\": \"tib.thou@heitu.tech\", \"phone\": \"+855093938855\", \"status\": \"active\", \"store_id\": 3, \"username\": \"yib.thou\", \"created_at\": \"2026-11-30 19:03:32\", \"updated_at\": \"2026-12-15 23:56:44\", \"last_login_at\": \"2026-12-15 22:20:14\"}',NULL,'2026-12-15 15:56:44'),(440,'project','customer','42','create',15,'Yib Thou',NULL,'{\"id\": 42, \"code\": \"CUS0033\", \"name\": \"Grand Coffee\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855973453558\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-16 10:15:47\", \"created_by\": 15, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-16 10:15:47\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-16 10:15:47\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-16 02:15:47'),(441,'project','customer','43','create',15,'Yib Thou',NULL,'{\"id\": 43, \"code\": \"CUS0034\", \"name\": \"Grand Coffee\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855973453558\", \"score\": null, \"remark\": null, \"source\": \"store\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-16 10:16:12\", \"created_by\": 15, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-16 10:16:12\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 15, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Yib Thou\", \"owner_user_name\": \"Yib Thou\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-16 10:16:12\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-16 02:16:12'),(442,'project','customer','44','create',13,'Ngorn Veth',NULL,'{\"id\": 44, \"code\": \"CUS0035\", \"name\": \"Tester\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855111111111\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-16 11:06:21\", \"created_by\": 13, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-16 11:06:21\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-16 11:06:21\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-16 03:06:21'),(443,'project','lead','10','create',13,'Ngorn Veth',NULL,'{\"id\": 10, \"phone\": \"+855111111111\", \"intent\": null, \"remark\": null, \"source\": \"referral\", \"status\": \"assigned\", \"wechat\": null, \"lead_no\": \"LD20261216-0001\", \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"lead_mode\": \"self\", \"claimed_at\": \"2026-12-16 11:06:21\", \"claimed_by\": 13, \"created_at\": \"2026-12-16 11:06:21\", \"created_by\": 13, \"quiz_grade\": null, \"quiz_total\": null, \"updated_at\": \"2026-12-16 11:06:21\", \"claim_stage\": \"claimed\", \"customer_id\": 44, \"quiz_budget\": null, \"contact_name\": \"Tester\", \"converted_at\": null, \"owner_user_id\": 13, \"quiz_timeline\": null, \"quiz_authority\": null, \"claimed_by_name\": \"Ngorn Veth\", \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"provider_user_id\": 13, \"quiz_requirement\": null, \"quiz_willingness\": null, \"customer_level_id\": null, \"provider_user_name\": \"Ngorn Veth\", \"customer_level_name\": null}',NULL,'2026-12-16 03:06:21'),(444,'project','customer','44','update',13,'Ngorn Veth','{\"id\": 44, \"code\": \"CUS0035\", \"name\": \"Tester\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855111111111\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": null, \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-16 11:06:21\", \"created_by\": 13, \"risk_level\": null, \"score_site\": null, \"updated_at\": \"2026-12-16 11:06:21\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": null, \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-16 11:06:21\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}','{\"id\": 44, \"code\": \"CUS0035\", \"name\": \"Tester\", \"tags\": null, \"tier\": \"dormant\", \"email\": null, \"level\": null, \"phone\": \"+855111111111\", \"score\": null, \"remark\": null, \"source\": \"lead\", \"status\": \"pending_installation\", \"wechat\": null, \"address\": null, \"store_id\": 3, \"telegram\": null, \"whatsapp\": null, \"grid_type\": \"on_grid\", \"tier_name\": \"沉睡客户\", \"created_at\": \"2026-12-16 11:06:21\", \"created_by\": 13, \"risk_level\": \"medium\", \"score_site\": null, \"updated_at\": \"2026-12-16 11:07:41\", \"order_count\": 0, \"score_scale\": null, \"total_score\": null, \"order_amount\": \"0.00\", \"partner_type\": \"none\", \"score_budget\": null, \"customer_type\": \"residential\", \"owner_user_id\": 13, \"score_payment\": null, \"score_urgency\": null, \"created_by_name\": \"Ngorn Veth\", \"owner_user_name\": \"Ngorn Veth\", \"score_update_at\": null, \"tier_updated_at\": \"2026-12-16 11:06:21\", \"score_difficulty\": null, \"total_won_amount\": \"0.00\", \"customer_level_id\": null, \"customer_level_name\": null}',NULL,'2026-12-16 03:07:41'),(445,'project','opportunity','17','create',13,'Ngorn Veth',NULL,'{\"project_no\": \"PJ202612-0016\", \"capacity_kw\": 10.1, \"customer_id\": 44}',NULL,'2026-12-16 03:08:26');
/*!40000 ALTER TABLE `audit_logs` ENABLE KEYS */;

--
-- Table structure for table `business_status_rules`
--

DROP TABLE IF EXISTS `business_status_rules`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `business_status_rules` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `domain` enum('lead','prospect','customer','order') NOT NULL,
  `status` varchar(40) NOT NULL,
  `category` enum('valid_lead','new_customer','deal','exclude') NOT NULL,
  `name` varchar(80) DEFAULT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT '1',
  `remark` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_domain_status` (`domain`,`status`)
) ENGINE=InnoDB AUTO_INCREMENT=16 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `business_status_rules`
--

/*!40000 ALTER TABLE `business_status_rules` DISABLE KEYS */;
INSERT INTO `business_status_rules` VALUES (1,'lead','new','valid_lead','新建',1,NULL,'2026-12-07 10:00:56','2026-12-11 04:07:23'),(2,'lead','following','valid_lead','跟进中',0,NULL,'2026-12-07 10:00:56','2026-12-11 04:07:23'),(3,'lead','converted','valid_lead','已转客户',0,NULL,'2026-12-07 10:00:56','2026-12-11 04:07:23'),(4,'lead','lost','exclude','已流失',0,NULL,'2026-12-07 10:00:56','2026-12-11 04:07:23'),(5,'customer','created','new_customer','新增客户',1,NULL,'2026-12-07 10:00:56','2026-12-07 10:00:56'),(6,'order','draft','exclude','草稿',1,NULL,'2026-12-07 10:00:56','2026-12-07 10:00:56'),(7,'order','confirmed','deal','已确认',1,NULL,'2026-12-07 10:00:56','2026-12-07 10:00:56'),(8,'order','cancelled','exclude','已作废',1,NULL,'2026-12-07 10:00:56','2026-12-07 10:00:56'),(9,'lead','unassigned','valid_lead','未分配',1,NULL,'2026-12-11 04:07:23','2026-12-11 04:07:23'),(10,'lead','assigned','valid_lead','已分配',1,NULL,'2026-12-11 04:07:23','2026-12-11 04:07:23'),(11,'lead','contacted','valid_lead','已联系',1,NULL,'2026-12-11 04:07:23','2026-12-11 04:07:23'),(12,'lead','qualified','valid_lead','已合格',1,NULL,'2026-12-11 04:07:23','2026-12-11 04:07:23'),(13,'lead','disqualified','exclude','不合格',1,NULL,'2026-12-11 04:07:23','2026-12-11 04:07:23'),(14,'lead','lost_lead','exclude','流失线索',1,NULL,'2026-12-11 04:07:23','2026-12-11 04:07:23');
/*!40000 ALTER TABLE `business_status_rules` ENABLE KEYS */;

--
-- Table structure for table `commission_adjustments`
--

DROP TABLE IF EXISTS `commission_adjustments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `commission_adjustments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `commission_id` bigint unsigned NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `before_json` json DEFAULT NULL,
  `after_json` json DEFAULT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_commission_adjust_commission` (`commission_id`),
  KEY `idx_commission_adjust_store` (`store_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `commission_adjustments`
--

/*!40000 ALTER TABLE `commission_adjustments` DISABLE KEYS */;
/*!40000 ALTER TABLE `commission_adjustments` ENABLE KEYS */;

--
-- Table structure for table `commission_records`
--

DROP TABLE IF EXISTS `commission_records`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `commission_records` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint unsigned NOT NULL,
  `order_no` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `lead_id` bigint unsigned DEFAULT NULL,
  `customer_id` bigint unsigned DEFAULT NULL,
  `rule_month` char(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_basis` decimal(14,2) NOT NULL DEFAULT '0.00',
  `commission_total` decimal(14,2) NOT NULL DEFAULT '0.00',
  `mode` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'split',
  `provider_user_id` bigint unsigned DEFAULT NULL,
  `provider_user_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `provider_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `provider_credit` decimal(8,3) NOT NULL DEFAULT '0.000',
  `owner_user_id` bigint unsigned DEFAULT NULL,
  `owner_user_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `owner_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `owner_credit` decimal(8,3) NOT NULL DEFAULT '0.000',
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `reversed_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_commission_order` (`order_id`),
  KEY `idx_commission_store` (`store_id`,`status`),
  KEY `idx_commission_provider` (`provider_user_id`,`status`),
  KEY `idx_commission_owner` (`owner_user_id`,`status`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `commission_records`
--

/*!40000 ALTER TABLE `commission_records` DISABLE KEYS */;
/*!40000 ALTER TABLE `commission_records` ENABLE KEYS */;

--
-- Table structure for table `commission_rules`
--

DROP TABLE IF EXISTS `commission_rules`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `commission_rules` (
  `store_id` bigint unsigned NOT NULL,
  `rule_month` char(7) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mode` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'split',
  `commission_rate` decimal(5,2) NOT NULL DEFAULT '2.50',
  `provider_share_pct` decimal(5,2) NOT NULL DEFAULT '16.00',
  `fixed_reward` decimal(12,2) NOT NULL DEFAULT '0.00',
  `team_commission_rate` decimal(5,2) NOT NULL DEFAULT '1.00',
  `updated_by` bigint unsigned DEFAULT NULL,
  `updated_by_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`store_id`,`rule_month`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `commission_rules`
--

/*!40000 ALTER TABLE `commission_rules` DISABLE KEYS */;
/*!40000 ALTER TABLE `commission_rules` ENABLE KEYS */;

--
-- Table structure for table `construction_logs`
--

DROP TABLE IF EXISTS `construction_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `construction_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `log_date` date NOT NULL,
  `content` varchar(1000) NOT NULL,
  `progress` int NOT NULL DEFAULT '0',
  `photo_ids` json DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_construction_logs_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `construction_logs`
--

/*!40000 ALTER TABLE `construction_logs` DISABLE KEYS */;
/*!40000 ALTER TABLE `construction_logs` ENABLE KEYS */;

--
-- Table structure for table `constructions`
--

DROP TABLE IF EXISTS `constructions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `constructions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `captain_user_id` bigint unsigned DEFAULT NULL,
  `captain_name` varchar(80) DEFAULT NULL,
  `crew_id` bigint unsigned DEFAULT NULL,
  `start_date` date DEFAULT NULL,
  `end_date` date DEFAULT NULL,
  `progress` int NOT NULL DEFAULT '0',
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_constructions_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `constructions`
--

/*!40000 ALTER TABLE `constructions` DISABLE KEYS */;
/*!40000 ALTER TABLE `constructions` ENABLE KEYS */;

--
-- Table structure for table `contracts`
--

DROP TABLE IF EXISTS `contracts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `contracts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `contract_no` varchar(40) NOT NULL,
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `deposit_ratio` decimal(5,2) NOT NULL DEFAULT '30.00',
  `signed_at` date DEFAULT NULL,
  `file_id` bigint unsigned DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `customer_confirmed_by` bigint unsigned DEFAULT NULL,
  `customer_confirmed_by_name` varchar(80) DEFAULT NULL,
  `customer_confirmed_at` datetime DEFAULT NULL,
  `customer_signature_file_id` bigint unsigned DEFAULT NULL,
  `company_stamped_by` bigint unsigned DEFAULT NULL,
  `company_stamped_by_name` varchar(80) DEFAULT NULL,
  `company_stamped_at` datetime DEFAULT NULL,
  `company_stamp_file_id` bigint unsigned DEFAULT NULL,
  `change_clause` varchar(2000) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_contracts_no` (`contract_no`),
  UNIQUE KEY `uk_contracts_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `contracts`
--

/*!40000 ALTER TABLE `contracts` DISABLE KEYS */;
INSERT INTO `contracts` VALUES (1,9,'CT202612-0001',14.30,30.00,'2026-12-02',NULL,'signed',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,1,'2026-12-02 04:10:25','2026-12-02 04:10:25'),(2,12,'CT202612-0002',550.00,30.00,'2026-12-15',NULL,'signed',24,'E2E store_clerk','2026-12-15 16:29:58',1,23,'E2E store_manager','2026-12-15 16:29:58',2,'E2E 变更条款：现场变更需客户书面确认',23,'2026-12-15 08:29:58','2026-12-15 08:30:03');
/*!40000 ALTER TABLE `contracts` ENABLE KEYS */;

--
-- Table structure for table `crews`
--

DROP TABLE IF EXISTS `crews`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `crews` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(120) NOT NULL,
  `leader_name` varchar(80) DEFAULT NULL,
  `captain_user_id` bigint unsigned DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_crews_code` (`code`),
  KEY `idx_crews_store` (`store_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `crews`
--

/*!40000 ALTER TABLE `crews` DISABLE KEYS */;
/*!40000 ALTER TABLE `crews` ENABLE KEYS */;

--
-- Table structure for table `customer_conversion_rules`
--

DROP TABLE IF EXISTS `customer_conversion_rules`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_conversion_rules` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `level_id` bigint unsigned NOT NULL,
  `level_name` varchar(80) DEFAULT NULL,
  `customer_type` enum('residential','commercial') NOT NULL,
  `intent_weight` decimal(6,2) NOT NULL DEFAULT '1.00',
  `deal_weight` decimal(6,2) NOT NULL DEFAULT '1.00',
  `status` enum('active','inactive') NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_level_type` (`level_id`,`customer_type`)
) ENGINE=InnoDB AUTO_INCREMENT=16 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `customer_conversion_rules`
--

/*!40000 ALTER TABLE `customer_conversion_rules` DISABLE KEYS */;
INSERT INTO `customer_conversion_rules` VALUES (1,1,'A级高价值重点客户','commercial',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-08 01:23:50'),(2,1,'A级高价值重点客户','residential',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56'),(3,2,'B级标准优质客户','commercial',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56'),(4,2,'B级标准优质客户','residential',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56'),(5,3,'C级潜力普通客户','commercial',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56'),(6,3,'C级潜力普通客户','residential',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56'),(7,4,'D级低价值/风险客户','commercial',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56'),(8,4,'D级低价值/风险客户','residential',1.00,1.00,'active','2026-12-07 10:00:56','2026-12-07 10:00:56');
/*!40000 ALTER TABLE `customer_conversion_rules` ENABLE KEYS */;

--
-- Table structure for table `customer_delete_requests`
--

DROP TABLE IF EXISTS `customer_delete_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_delete_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `customer_id` bigint unsigned NOT NULL,
  `customer_code` varchar(40) DEFAULT NULL,
  `customer_name` varchar(120) NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `reason` varchar(500) DEFAULT NULL,
  `status` enum('pending_manager','pending_admin','approved','rejected') NOT NULL DEFAULT 'pending_manager',
  `requested_by` bigint unsigned NOT NULL,
  `requested_by_name` varchar(80) DEFAULT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `manager_reviewed_by` bigint unsigned DEFAULT NULL,
  `manager_reviewed_by_name` varchar(80) DEFAULT NULL,
  `manager_reviewed_at` datetime DEFAULT NULL,
  `manager_review_remark` varchar(500) DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_customer` (`customer_id`),
  KEY `idx_status_store` (`status`,`store_id`),
  KEY `idx_requested_by` (`requested_by`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `customer_delete_requests`
--

/*!40000 ALTER TABLE `customer_delete_requests` DISABLE KEYS */;
INSERT INTO `customer_delete_requests` VALUES (1,14,'CUS0011','sandra',3,'testing','pending_admin',13,'Ngorn Veth',NULL,14,'Zhang Mincan','2026-12-08 18:16:44',NULL,NULL,NULL,NULL,'2026-12-08 11:37:37'),(2,2,'CUS0002','Sokong',3,'testing','pending_admin',13,'Ngorn Veth',NULL,14,'Zhang Mincan','2026-12-08 18:16:47',NULL,NULL,NULL,NULL,'2026-12-08 11:37:55');
/*!40000 ALTER TABLE `customer_delete_requests` ENABLE KEYS */;

--
-- Table structure for table `customer_level_change_requests`
--

DROP TABLE IF EXISTS `customer_level_change_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_level_change_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `customer_id` bigint unsigned NOT NULL,
  `customer_code` varchar(40) DEFAULT NULL,
  `customer_name` varchar(120) NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `old_level_id` bigint unsigned DEFAULT NULL,
  `old_level_name` varchar(80) DEFAULT NULL,
  `new_level_id` bigint unsigned DEFAULT NULL,
  `new_level_name` varchar(80) DEFAULT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `requested_by_name` varchar(80) DEFAULT NULL,
  `status` enum('pending_manager','approved','rejected') NOT NULL DEFAULT 'pending_manager',
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `new_score` int DEFAULT NULL,
  `new_level` enum('A','B','C','D') DEFAULT NULL,
  `score_urgency` int DEFAULT NULL,
  `score_budget` int DEFAULT NULL,
  `score_payment` int DEFAULT NULL,
  `score_site` int DEFAULT NULL,
  `score_scale` int DEFAULT NULL,
  `tags` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_level_change_customer` (`customer_id`),
  KEY `idx_level_change_status_store` (`status`,`store_id`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `customer_level_change_requests`
--

/*!40000 ALTER TABLE `customer_level_change_requests` DISABLE KEYS */;
INSERT INTO `customer_level_change_requests` VALUES (1,15,'CUS0012','Cafe House',3,NULL,NULL,1,'A级高价值重点客户',15,'Yib Thou','approved',14,'Zhang Mincan','2026-12-07 18:00:51',NULL,'2026-12-07 17:59:52',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(2,16,'CUS0013','Reum Sameorn',3,NULL,NULL,3,'C级潜力普通客户',13,'Ngorn Veth','approved',14,'Zhang Mincan','2026-12-08 18:16:42',NULL,'2026-12-07 18:10:22',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(3,19,'CUS0016','Mr.Michell',3,NULL,NULL,3,'C级潜力普通客户',13,'Ngorn Veth','approved',14,'Zhang Mincan','2026-12-11 19:03:52',NULL,'2026-12-11 09:34:37',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(4,20,'CUS0017','nanny next store to T&Y',3,NULL,NULL,3,'C级潜力普通客户',13,'Ngorn Veth','approved',14,'Zhang Mincan','2026-12-11 19:03:59',NULL,'2026-12-09 14:24:39',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),(5,21,'CUS0018','Thierry dudouet',3,NULL,NULL,4,'D级低价值/风险客户',13,'Ngorn Veth','approved',14,'Zhang Mincan','2026-12-11 19:03:56',NULL,'2026-12-09 16:58:51',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
/*!40000 ALTER TABLE `customer_level_change_requests` ENABLE KEYS */;

--
-- Table structure for table `customer_owner_change_requests`
--

DROP TABLE IF EXISTS `customer_owner_change_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_owner_change_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `customer_id` bigint unsigned NOT NULL,
  `customer_code` varchar(40) DEFAULT NULL,
  `customer_name` varchar(120) NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `old_owner_id` bigint unsigned DEFAULT NULL,
  `old_owner_name` varchar(80) DEFAULT NULL,
  `new_owner_id` bigint unsigned NOT NULL,
  `new_owner_name` varchar(80) DEFAULT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `requested_by_name` varchar(80) DEFAULT NULL,
  `status` enum('pending_admin','approved','rejected') NOT NULL DEFAULT 'pending_admin',
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_owner_change_customer` (`customer_id`),
  KEY `idx_owner_change_status_store` (`status`,`store_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `customer_owner_change_requests`
--

/*!40000 ALTER TABLE `customer_owner_change_requests` DISABLE KEYS */;
/*!40000 ALTER TABLE `customer_owner_change_requests` ENABLE KEYS */;

--
-- Table structure for table `customer_refunds`
--

DROP TABLE IF EXISTS `customer_refunds`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `customer_refunds` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `refund_no` varchar(40) NOT NULL,
  `customer_id` bigint unsigned NOT NULL,
  `order_id` bigint unsigned DEFAULT NULL,
  `prospect_id` bigint unsigned DEFAULT NULL,
  `store_id` bigint unsigned NOT NULL,
  `sales_user_id` bigint unsigned DEFAULT NULL,
  `sales_user_name` varchar(80) DEFAULT NULL,
  `refund_type` enum('full','partial') NOT NULL DEFAULT 'partial',
  `previous_customer_status` varchar(30) DEFAULT NULL,
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `status` varchar(30) NOT NULL DEFAULT 'pending_manager',
  `reason` varchar(500) DEFAULT NULL,
  `requested_by` bigint unsigned DEFAULT NULL,
  `requested_by_name` varchar(80) DEFAULT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_customer_refunds_no` (`refund_no`),
  KEY `idx_customer_refunds_customer` (`customer_id`),
  KEY `idx_customer_refunds_order` (`order_id`),
  KEY `idx_customer_refunds_status` (`store_id`,`status`),
  KEY `idx_customer_refunds_completed` (`completed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `customer_refunds`
--

/*!40000 ALTER TABLE `customer_refunds` DISABLE KEYS */;
/*!40000 ALTER TABLE `customer_refunds` ENABLE KEYS */;

--
-- Table structure for table `customers`
--

DROP TABLE IF EXISTS `customers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `customers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `name` varchar(120) NOT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `email` varchar(120) DEFAULT NULL,
  `telegram` varchar(120) DEFAULT NULL,
  `whatsapp` varchar(120) DEFAULT NULL,
  `wechat` varchar(120) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `source` varchar(40) DEFAULT NULL,
  `customer_level_id` bigint unsigned DEFAULT NULL,
  `customer_level_name` varchar(80) DEFAULT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'active',
  `tier` varchar(20) DEFAULT NULL,
  `tier_name` varchar(40) DEFAULT NULL,
  `tier_updated_at` datetime DEFAULT NULL,
  `total_won_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `order_count` int NOT NULL DEFAULT '0',
  `order_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `score_scale` int DEFAULT NULL,
  `score_urgency` int DEFAULT NULL,
  `score_payment` int DEFAULT NULL,
  `score_difficulty` int DEFAULT NULL,
  `total_score` int DEFAULT NULL,
  `customer_type` varchar(20) DEFAULT NULL,
  `partner_type` varchar(20) NOT NULL DEFAULT 'none',
  `grid_type` varchar(20) DEFAULT NULL,
  `risk_level` varchar(20) DEFAULT NULL,
  `owner_user_id` bigint unsigned DEFAULT NULL,
  `owner_user_name` varchar(80) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `score` int DEFAULT NULL,
  `level` enum('A','B','C','D') DEFAULT NULL,
  `tags` json DEFAULT NULL,
  `score_update_at` datetime DEFAULT NULL,
  `score_budget` int DEFAULT NULL,
  `score_site` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_customers_code` (`code`),
  KEY `idx_customers_store` (`store_id`),
  KEY `idx_customers_phone` (`phone`),
  KEY `idx_customers_level` (`customer_level_id`),
  KEY `idx_customers_score` (`total_score`),
  KEY `idx_customers_tags` (`customer_type`,`grid_type`,`risk_level`),
  KEY `idx_customers_status` (`status`),
  KEY `idx_customers_grade` (`level`),
  KEY `idx_customers_score2` (`score`),
  KEY `idx_customers_tier` (`tier`),
  KEY `idx_customers_partner_type` (`partner_type`)
) ENGINE=InnoDB AUTO_INCREMENT=45 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `customers`
--

/*!40000 ALTER TABLE `customers` DISABLE KEYS */;
INSERT INTO `customers` VALUES (2,'CUS0002',3,'Sokong','081983022',NULL,NULL,NULL,NULL,'kampot','store',NULL,NULL,'active','normal','普通客户','2026-12-13 23:06:33',0.00,1,4448.37,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-01 10:01:55','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(14,'CUS0011',3,'sandra','+85512333333','hjsdjdd',NULL,NULL,NULL,'kampot','referral',NULL,NULL,'active','normal','普通客户','2026-12-13 23:06:33',0.00,1,2285.71,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-02 09:07:28','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(15,'CUS0012',3,'Cafe House','+85593938855','cafehouse@gmail.com',NULL,NULL,NULL,NULL,'referral',1,'A级高价值重点客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,15,'Yib Thou',15,'Yib Thou',NULL,'2026-12-06 13:14:33','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(16,'CUS0013',3,'Reum Sameorn',NULL,NULL,NULL,NULL,NULL,'GenZ store','store',3,'C级潜力普通客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth','potential customer','2026-12-07 03:08:28','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(17,'CUS0014',3,'July Cafe',NULL,NULL,NULL,NULL,NULL,NULL,'lead',2,'B级标准优质客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth','under current survey from Yuth and not yet confirm about the structural design','2026-12-08 09:50:27','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(18,'CUS0015',3,'Maurizio',NULL,NULL,'@y0mam4',NULL,NULL,NULL,'lead',1,'A级高价值重点客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-08 09:53:09','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(19,'CUS0016',3,'Mr.Michell',NULL,NULL,NULL,NULL,NULL,NULL,'lead',3,'C级潜力普通客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-09 03:47:38','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(20,'CUS0017',3,'nanny next store to T&Y',NULL,NULL,NULL,NULL,NULL,NULL,'lead',3,'C级潜力普通客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-09 04:25:08','2026-12-13 15:06:33',NULL,NULL,NULL,NULL,NULL,NULL),(21,'CUS0018',3,'Thierry Dudouet','+855966485787',NULL,NULL,NULL,NULL,NULL,'lead',4,'D级低价值/风险客户','active','dormant','沉睡客户','2026-12-13 23:06:33',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-09 08:58:27','2026-12-15 08:46:07',NULL,NULL,NULL,NULL,NULL,NULL),(42,'CUS0033',3,'Grand Coffee','+855973453558',NULL,NULL,NULL,NULL,NULL,'store',NULL,NULL,'pending_installation','dormant','沉睡客户','2026-12-16 10:15:47',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,15,'Yib Thou',15,'Yib Thou',NULL,'2026-12-16 02:15:47','2026-12-16 02:15:47',NULL,NULL,NULL,NULL,NULL,NULL),(43,'CUS0034',3,'Grand Coffee','+855973453558',NULL,NULL,NULL,NULL,NULL,'store',NULL,NULL,'pending_installation','dormant','沉睡客户','2026-12-16 10:16:12',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,NULL,'none',NULL,NULL,15,'Yib Thou',15,'Yib Thou',NULL,'2026-12-16 02:16:12','2026-12-16 02:16:12',NULL,NULL,NULL,NULL,NULL,NULL),(44,'CUS0035',3,'Tester','+855111111111',NULL,NULL,NULL,NULL,NULL,'lead',NULL,NULL,'pending_installation','dormant','沉睡客户','2026-12-16 11:06:21',0.00,0,0.00,NULL,NULL,NULL,NULL,NULL,'residential','none','on_grid','medium',13,'Ngorn Veth',13,'Ngorn Veth',NULL,'2026-12-16 03:06:21','2026-12-16 03:07:41',NULL,NULL,NULL,NULL,NULL,NULL);
/*!40000 ALTER TABLE `customers` ENABLE KEYS */;

--
-- Table structure for table `electrical_quote_items`
--

DROP TABLE IF EXISTS `electrical_quote_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `electrical_quote_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `electrical_quote_id` bigint unsigned NOT NULL,
  `item_type` enum('labor','purchased_material','inventory_material') NOT NULL,
  `name` varchar(160) NOT NULL,
  `spec` varchar(255) DEFAULT NULL,
  `unit` varchar(40) DEFAULT NULL,
  `qty` decimal(12,3) NOT NULL DEFAULT '0.000',
  `unit_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `product_id` bigint unsigned DEFAULT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `sort` int NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_electrical_quote_items` (`electrical_quote_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `electrical_quote_items`
--

/*!40000 ALTER TABLE `electrical_quote_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `electrical_quote_items` ENABLE KEYS */;

--
-- Table structure for table `electrical_quotes`
--

DROP TABLE IF EXISTS `electrical_quotes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `electrical_quotes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `status` enum('draft','pending','approved','rejected') NOT NULL DEFAULT 'draft',
  `version` int NOT NULL DEFAULT '1',
  `total_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `remark` varchar(500) DEFAULT NULL,
  `merged_quote_id` bigint unsigned DEFAULT NULL,
  `submitted_by` bigint unsigned DEFAULT NULL,
  `submitted_by_name` varchar(80) DEFAULT NULL,
  `submitted_at` datetime DEFAULT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(500) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_electrical_quote_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `electrical_quotes`
--

/*!40000 ALTER TABLE `electrical_quotes` DISABLE KEYS */;
/*!40000 ALTER TABLE `electrical_quotes` ENABLE KEYS */;

--
-- Table structure for table `engineers`
--

DROP TABLE IF EXISTS `engineers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `engineers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(80) NOT NULL,
  `type` varchar(30) NOT NULL DEFAULT 'electrical',
  `phone` varchar(40) DEFAULT NULL,
  `user_id` bigint unsigned DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_engineers_code` (`code`),
  KEY `idx_engineers_user` (`user_id`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `engineers`
--

/*!40000 ALTER TABLE `engineers` DISABLE KEYS */;
/*!40000 ALTER TABLE `engineers` ENABLE KEYS */;

--
-- Table structure for table `equivalent_settings`
--

DROP TABLE IF EXISTS `equivalent_settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `equivalent_settings` (
  `id` tinyint unsigned NOT NULL DEFAULT '1',
  `base_price_3_6kw` decimal(14,2) NOT NULL DEFAULT '3600.00',
  `residential_coefficient` decimal(8,3) NOT NULL DEFAULT '1.000',
  `commercial_coefficient` decimal(8,3) NOT NULL DEFAULT '1.200',
  `updated_by` bigint unsigned DEFAULT NULL,
  `updated_by_name` varchar(80) DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `equivalent_settings`
--

/*!40000 ALTER TABLE `equivalent_settings` DISABLE KEYS */;
INSERT INTO `equivalent_settings` VALUES (1,3600.00,1.000,1.200,NULL,NULL,'2026-12-08 03:47:16');
/*!40000 ALTER TABLE `equivalent_settings` ENABLE KEYS */;

--
-- Table structure for table `files`
--

DROP TABLE IF EXISTS `files`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `files` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `file_no` varchar(40) NOT NULL,
  `biz_type` varchar(40) DEFAULT NULL,
  `biz_id` bigint unsigned DEFAULT NULL,
  `filename` varchar(255) NOT NULL,
  `mime` varchar(120) DEFAULT NULL,
  `size` int unsigned NOT NULL DEFAULT '0',
  `path` varchar(500) NOT NULL,
  `uploaded_by` bigint unsigned DEFAULT NULL,
  `uploaded_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_files_no` (`file_no`),
  KEY `idx_files_biz` (`biz_type`,`biz_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `files`
--

/*!40000 ALTER TABLE `files` DISABLE KEYS */;
/*!40000 ALTER TABLE `files` ENABLE KEYS */;

--
-- Table structure for table `lead_claim_requests`
--

DROP TABLE IF EXISTS `lead_claim_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lead_claim_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `lead_id` bigint unsigned NOT NULL,
  `lead_no` varchar(40) DEFAULT NULL,
  `store_id` bigint unsigned NOT NULL,
  `contact_name` varchar(120) DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `requested_by_name` varchar(80) DEFAULT NULL,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lead_claim_lead` (`lead_id`,`status`),
  KEY `idx_lead_claim_store` (`store_id`,`status`),
  KEY `idx_lead_claim_requester` (`requested_by`,`status`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lead_claim_requests`
--

/*!40000 ALTER TABLE `lead_claim_requests` DISABLE KEYS */;
INSERT INTO `lead_claim_requests` VALUES (1,2,'LD20261208-0001',3,'July Cafe',NULL,13,'Ngorn Veth','approved',14,'Zhang Mincan','2026-12-08 17:47:08',NULL,'2026-12-08 09:02:07','2026-12-08 09:47:08');
/*!40000 ALTER TABLE `lead_claim_requests` ENABLE KEYS */;

--
-- Table structure for table `lead_duplicate_arbitrations`
--

DROP TABLE IF EXISTS `lead_duplicate_arbitrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lead_duplicate_arbitrations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint unsigned NOT NULL,
  `customer_id` bigint unsigned DEFAULT NULL,
  `customer_code` varchar(40) DEFAULT NULL,
  `customer_name` varchar(120) DEFAULT NULL,
  `lead_id` bigint unsigned NOT NULL,
  `lead_no` varchar(40) DEFAULT NULL,
  `prospect_id` bigint unsigned DEFAULT NULL,
  `prospect_no` varchar(40) DEFAULT NULL,
  `new_owner_user_id` bigint unsigned DEFAULT NULL,
  `new_owner_user_name` varchar(80) DEFAULT NULL,
  `original_owner_user_id` bigint unsigned DEFAULT NULL,
  `original_owner_user_name` varchar(80) DEFAULT NULL,
  `status` enum('pending','closed_duplicate','independent') NOT NULL DEFAULT 'pending',
  `reason` varchar(500) DEFAULT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_lead_arbitration_lead` (`lead_id`),
  KEY `idx_lead_arbitration_store_status` (`store_id`,`status`),
  KEY `idx_lead_arbitration_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lead_duplicate_arbitrations`
--

/*!40000 ALTER TABLE `lead_duplicate_arbitrations` DISABLE KEYS */;
/*!40000 ALTER TABLE `lead_duplicate_arbitrations` ENABLE KEYS */;

--
-- Table structure for table `lead_followups`
--

DROP TABLE IF EXISTS `lead_followups`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lead_followups` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `lead_id` bigint unsigned NOT NULL,
  `content` varchar(1000) NOT NULL,
  `status` varchar(20) DEFAULT NULL,
  `next_follow_at` date DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lead_followups_lead` (`lead_id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lead_followups`
--

/*!40000 ALTER TABLE `lead_followups` DISABLE KEYS */;
INSERT INTO `lead_followups` VALUES (1,2,'线索已转为客户 CUS0014','converted',NULL,13,'Ngorn Veth','2026-12-08 09:50:27'),(2,1,'线索已转为客户 CUS0015','converted',NULL,13,'Ngorn Veth','2026-12-08 09:53:09');
/*!40000 ALTER TABLE `lead_followups` ENABLE KEYS */;

--
-- Table structure for table `lead_transfers`
--

DROP TABLE IF EXISTS `lead_transfers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lead_transfers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `lead_id` bigint unsigned NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `from_provider_id` bigint unsigned DEFAULT NULL,
  `from_provider_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `to_provider_id` bigint unsigned DEFAULT NULL,
  `to_provider_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `from_owner_id` bigint unsigned DEFAULT NULL,
  `from_owner_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `to_owner_id` bigint unsigned DEFAULT NULL,
  `to_owner_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lead_transfers_lead` (`lead_id`),
  KEY `idx_lead_transfers_store` (`store_id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `lead_transfers`
--

/*!40000 ALTER TABLE `lead_transfers` DISABLE KEYS */;
INSERT INTO `lead_transfers` VALUES (1,2,3,1,'系统管理员',15,'Yib Thou',13,'Ngorn Veth',15,'Yib Thou','线索角色移交',1,'系统管理员','2026-12-15 08:49:02'),(2,1,3,1,'系统管理员',14,'Zhang Mincan',13,'Ngorn Veth',13,'Ngorn Veth','线索角色移交',1,'系统管理员','2026-12-15 08:49:16'),(3,5,3,13,'Ngorn Veth',14,'Zhang Mincan',13,'Ngorn Veth',13,'Ngorn Veth','线索角色移交',1,'系统管理员','2026-12-15 08:49:26');
/*!40000 ALTER TABLE `lead_transfers` ENABLE KEYS */;

--
-- Table structure for table `leads`
--

DROP TABLE IF EXISTS `leads`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `leads` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `lead_no` varchar(40) NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `contact_name` varchar(120) NOT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `telegram` varchar(120) DEFAULT NULL,
  `whatsapp` varchar(120) DEFAULT NULL,
  `wechat` varchar(120) DEFAULT NULL,
  `intent` varchar(1000) DEFAULT NULL,
  `quiz_willingness` int DEFAULT NULL COMMENT '安装意愿 0-20',
  `quiz_requirement` int DEFAULT NULL COMMENT '需求明确度 0-20',
  `quiz_budget` int DEFAULT NULL COMMENT '预算准备度 0-20',
  `quiz_timeline` int DEFAULT NULL COMMENT '安装时间 0-20',
  `quiz_authority` int DEFAULT NULL COMMENT '决策权 0-20',
  `quiz_total` int DEFAULT NULL COMMENT '问卷总分 0-100',
  `quiz_grade` varchar(2) DEFAULT NULL,
  `customer_level_id` bigint unsigned DEFAULT NULL COMMENT '自动匹配的客户等级',
  `customer_level_name` varchar(80) DEFAULT NULL COMMENT '客户等级名称冗余',
  `status` varchar(20) NOT NULL DEFAULT 'new',
  `lead_mode` enum('public','self') NOT NULL DEFAULT 'self',
  `claim_stage` varchar(20) NOT NULL DEFAULT 'clerk',
  `source` varchar(40) NOT NULL DEFAULT 'store',
  `owner_user_id` bigint unsigned DEFAULT NULL,
  `owner_user_name` varchar(80) DEFAULT NULL,
  `provider_user_id` bigint unsigned DEFAULT NULL,
  `provider_user_name` varchar(80) DEFAULT NULL,
  `claimed_by` bigint unsigned DEFAULT NULL,
  `claimed_by_name` varchar(80) DEFAULT NULL,
  `claimed_at` datetime DEFAULT NULL,
  `customer_id` bigint unsigned DEFAULT NULL,
  `converted_at` datetime DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_leads_no` (`lead_no`),
  KEY `idx_leads_store` (`store_id`),
  KEY `idx_leads_status` (`status`),
  KEY `idx_leads_owner` (`owner_user_id`),
  KEY `idx_leads_customer` (`customer_id`),
  KEY `idx_leads_store_phone` (`store_id`,`phone`),
  KEY `idx_leads_claim_stage` (`claim_stage`),
  KEY `idx_leads_quiz_total` (`quiz_total`),
  KEY `idx_leads_level` (`customer_level_id`),
  KEY `idx_leads_quiz_grade` (`quiz_grade`),
  KEY `idx_leads_provider` (`provider_user_id`)
) ENGINE=InnoDB AUTO_INCREMENT=11 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `leads`
--

/*!40000 ALTER TABLE `leads` DISABLE KEYS */;
INSERT INTO `leads` VALUES (1,'LD20261207-0001',3,'Maurizio',NULL,'@y0mam4',NULL,NULL,'Mr. Maurizio, an Italian national from Switzerland, is building his new house in Kampot. He will have three houses and plans to add solar power systems to them gradually. His requirements will grow step by step. One house was designed earlier, but he said at the end of November that it went over budget, so it is being redesigned now.\n\nHe prefers DEYE invertor',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'qualified','public','claimed','referral',13,'Ngorn Veth',14,'Zhang Mincan',NULL,NULL,NULL,18,'2026-12-08 17:53:09',NULL,1,'系统管理员','2026-12-07 13:08:29','2026-12-15 08:49:16'),(2,'LD20261208-0001',3,'July Cafe',NULL,NULL,NULL,NULL,'The client want her cafe to be powered by solar system first which is phase one.\nphase one approximately 10-15kW capacity of pv module;\nphase two 5-10kW',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'qualified','public','claimed','referral',15,'Yib Thou',15,'Yib Thou',13,'Ngorn Veth','2026-12-08 17:47:08',17,'2026-12-08 17:50:27','Tib Thou cousin\'s is a stakeholder of the cafe;\nKer Virakyuth the structure engineer has been there with Michael and Veth;',1,'系统管理员','2026-12-08 03:59:12','2026-12-15 08:49:02'),(3,'LD20261209-0001',3,'Mr.Michell',NULL,NULL,NULL,NULL,'he said he might install solar ,he wants to wait a few more months , he has a house and he has 2 Air Conditioner.',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'assigned','self','claimed','store_visit',13,'Ngorn Veth',13,'Ngorn Veth',13,'Ngorn Veth','2026-12-09 11:47:39',19,NULL,NULL,13,'Ngorn Veth','2026-12-09 03:47:38','2026-12-13 20:23:38'),(4,'LD20261209-0002',3,'nanny next store to T&Y',NULL,NULL,NULL,NULL,'potentially install if the price range is good',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'assigned','self','claimed','store_visit',13,'Ngorn Veth',13,'Ngorn Veth',13,'Ngorn Veth','2026-12-09 12:25:08',20,NULL,NULL,13,'Ngorn Veth','2026-12-09 04:25:08','2026-12-13 20:23:38'),(5,'LD20261209-0003',3,'Thierry Dudouet','+855966485787',NULL,NULL,NULL,'Mr.Theirry has already installed his solar system and also an inverter, but he is looking to installed another solar system for his pool next year',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'assigned','self','claimed','store_visit',13,'Ngorn Veth',14,'Zhang Mincan',13,'Ngorn Veth','2026-12-09 16:58:27',21,NULL,NULL,13,'Ngorn Veth','2026-12-09 08:58:27','2026-12-15 08:49:26'),(10,'LD20261216-0001',3,'Tester','+855111111111',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'assigned','self','claimed','referral',13,'Ngorn Veth',13,'Ngorn Veth',13,'Ngorn Veth','2026-12-16 11:06:21',44,NULL,NULL,13,'Ngorn Veth','2026-12-16 03:06:21','2026-12-16 03:06:21');
/*!40000 ALTER TABLE `leads` ENABLE KEYS */;

--
-- Table structure for table `login_codes`
--

DROP TABLE IF EXISTS `login_codes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `login_codes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `code_hash` varchar(120) NOT NULL,
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `attempts` int NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_login_codes_user` (`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `login_codes`
--

/*!40000 ALTER TABLE `login_codes` DISABLE KEYS */;
/*!40000 ALTER TABLE `login_codes` ENABLE KEYS */;

--
-- Table structure for table `material_issue_items`
--

DROP TABLE IF EXISTS `material_issue_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `material_issue_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `issue_id` bigint unsigned NOT NULL,
  `product_id` bigint unsigned NOT NULL,
  `product_code` varchar(40) DEFAULT NULL,
  `product_name` varchar(160) NOT NULL,
  `unit` varchar(20) DEFAULT NULL,
  `qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `cost_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  KEY `idx_issue_items_issue` (`issue_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `material_issue_items`
--

/*!40000 ALTER TABLE `material_issue_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `material_issue_items` ENABLE KEYS */;

--
-- Table structure for table `material_issues`
--

DROP TABLE IF EXISTS `material_issues`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `material_issues` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `issue_no` varchar(40) NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `store_id` bigint unsigned NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `total_cost` decimal(14,2) NOT NULL DEFAULT '0.00',
  `requested_by` bigint unsigned DEFAULT NULL,
  `requested_by_name` varchar(80) DEFAULT NULL,
  `approved_by` bigint unsigned DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `issued_at` datetime DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_material_issues_no` (`issue_no`),
  KEY `idx_material_issues_project` (`project_id`),
  KEY `idx_material_issues_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `material_issues`
--

/*!40000 ALTER TABLE `material_issues` DISABLE KEYS */;
/*!40000 ALTER TABLE `material_issues` ENABLE KEYS */;

--
-- Table structure for table `material_returns`
--

DROP TABLE IF EXISTS `material_returns`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `material_returns` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `return_no` varchar(40) NOT NULL,
  `issue_id` bigint unsigned NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `store_id` bigint unsigned NOT NULL,
  `items` json NOT NULL,
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `operator_id` bigint unsigned DEFAULT NULL,
  `operator_name` varchar(80) DEFAULT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_material_returns_no` (`return_no`),
  KEY `idx_material_returns_project` (`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `material_returns`
--

/*!40000 ALTER TABLE `material_returns` DISABLE KEYS */;
/*!40000 ALTER TABLE `material_returns` ENABLE KEYS */;

--
-- Table structure for table `notifications`
--

DROP TABLE IF EXISTS `notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned DEFAULT NULL,
  `role` varchar(40) DEFAULT NULL,
  `title` varchar(160) NOT NULL,
  `content` varchar(1000) DEFAULT NULL,
  `type` varchar(30) NOT NULL DEFAULT 'system',
  `biz_type` varchar(30) DEFAULT NULL,
  `biz_id` bigint unsigned DEFAULT NULL,
  `channel` varchar(30) NOT NULL DEFAULT 'internal',
  `is_read` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user` (`user_id`,`is_read`),
  KEY `idx_notifications_role` (`role`,`is_read`)
) ENGINE=InnoDB AUTO_INCREMENT=148 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notifications`
--

/*!40000 ALTER TABLE `notifications` DISABLE KEYS */;
INSERT INTO `notifications` VALUES (1,14,NULL,'新销售单：SO20261201-0001','Ngorn Veth 开单 2350，已生成项目工单 PJ202612-0001，请安排勘测。','sales','sales_order',1,'internal',0,'2026-12-01 09:39:01'),(2,14,NULL,'新销售单：SO20261201-0002','Ngorn Veth 开单 4448.37，已生成项目工单 PJ202612-0002，请安排勘测。','sales','sales_order',2,'internal',0,'2026-12-01 10:01:55'),(3,14,NULL,'勘测已提交：PJ202612-0004','客户 QA_PRESALES_TEST 的勘测信息已由 系统管理员 提交，可继续录入方案报价。','project','project',4,'internal',0,'2026-12-01 10:02:52'),(4,14,NULL,'报价待审批：PJ202612-0004','系统管理员 提交了项目 PJ202612-0004 的报价，金额 4600，请审批。','project','project',4,'internal',0,'2026-12-01 10:02:52'),(5,14,NULL,'新销售单：SO20261201-0004','系统管理员 开单 2350，已生成项目工单 PJ202612-0005，请安排勘测。','sales','sales_order',4,'internal',0,'2026-12-01 10:14:16'),(6,14,NULL,'新销售单：SO20261201-0005','系统管理员 开单 2350，已生成项目工单 PJ202612-0006，请安排勘测。','sales','sales_order',5,'internal',0,'2026-12-01 10:16:07'),(7,14,NULL,'新售后服务请求：SR20261202-0001','Sokong 报修（repair），请尽快安排工程师。','aftersales','service_request',1,'internal',0,'2026-12-02 02:01:45'),(8,14,NULL,'新销售单：SO20261202-0001','Ngorn Veth 开单 714.29，已生成项目工单 PJ202612-0007，请安排勘测。','sales','sales_order',6,'internal',0,'2026-12-02 03:29:58'),(9,14,NULL,'新销售单：SO20261202-0001','Ngorn Veth 开单 3804，已生成项目工单 PJ202612-0007，请安排勘测。','sales','sales_order',7,'internal',0,'2026-12-02 03:39:39'),(10,14,NULL,'新销售单：SO20261202-0002','系统管理员 开单 14.3，已生成项目工单 PJ202612-0008，请安排勘测。','sales','sales_order',8,'internal',0,'2026-12-02 03:59:17'),(12,1,NULL,'销售单已确认：SO20261202-0002','你的销售单已由 系统管理员 确认，可继续推进勘测与施工。','sales','sales_order',8,'internal',1,'2026-12-02 03:59:32'),(37,14,NULL,'勘测已提交：PJ202612-0007','客户 Veth 的勘测信息已由 Ngorn Veth 提交，可继续录入方案报价。','project','project',8,'internal',0,'2026-12-02 07:48:41'),(38,14,NULL,'新销售单：SO20261202-0003','Ngorn Veth 开单 2285.71，已生成项目工单 PJ202612-0009，请安排勘测。','sales','sales_order',9,'internal',0,'2026-12-02 09:08:37'),(40,14,NULL,'新售后服务请求：SR20261202-0002','sandra 报修（repair），请尽快安排工程师。','aftersales','service_request',3,'internal',0,'2026-12-02 09:28:25'),(42,13,NULL,'销售单已确认：SO20261202-0003','你的销售单已由 系统管理员 确认，可继续推进勘测与施工。','sales','sales_order',9,'internal',0,'2026-12-06 14:13:42'),(43,14,NULL,'客户分级变更申请（待店长审批）','Yib Thou 申请将客户「Cafe House」的分级调整为 A级高价值重点客户','approval','customer_level_change_request',1,'internal',0,'2026-12-07 09:59:52'),(44,15,NULL,'客户分级变更申请已通过','客户「Cafe House」的分级已调整为 A级高价值重点客户','approval','customer_level_change_request',1,'internal',1,'2026-12-07 10:00:51'),(45,14,NULL,'客户分级变更申请（待店长审批）','Ngorn Veth 申请将客户「Reum Sameorn」的分级调整为 C级潜力普通客户','approval','customer_level_change_request',2,'internal',0,'2026-12-07 10:10:22'),(46,14,NULL,'客户删除申请（待店长审批）','Ngorn Veth 申请删除客户「sandra」','approval','customer_delete_request',1,'internal',0,'2026-12-08 03:37:37'),(47,14,NULL,'客户删除申请（待店长审批）','Ngorn Veth 申请删除客户「Sokong」','approval','customer_delete_request',2,'internal',0,'2026-12-08 03:37:55'),(48,14,NULL,'公共池新线索待认领','管理员发布了新线索「July Cafe」（LD20261208-0001），请及时认领。','lead','lead',2,'internal',0,'2026-12-08 03:59:12'),(49,14,NULL,'线索认领申请待审批','店员 Ngorn Veth 申请认领线索「July Cafe」（LD20261208-0001），请及时审批。','lead','lead',2,'internal',0,'2026-12-08 09:02:07'),(50,13,NULL,'审批结果通知：线索认领申请','线索认领申请「LD20261208-0001」已通过','approval','lead_claim',1,'internal',0,'2026-12-08 09:47:08'),(51,13,NULL,'审批结果通知：客户分级变更申请','客户分级变更申请「CUS0013」已通过','approval','customer_level',2,'internal',0,'2026-12-08 10:16:42'),(52,13,NULL,'审批结果通知：客户删除申请','客户删除申请「CUS0011」已通过店长审批，等待管理员终审','approval','customer_delete',1,'internal',0,'2026-12-08 10:16:44'),(53,13,NULL,'审批结果通知：客户删除申请','客户删除申请「CUS0002」已通过店长审批，等待管理员终审','approval','customer_delete',2,'internal',0,'2026-12-08 10:16:47'),(54,14,NULL,'客户分级变更申请（待店长审批）','Ngorn Veth 申请将客户「Mr.Michell」的分级调整为 C级潜力普通客户','approval','customer_level_change_request',3,'internal',0,'2026-12-09 06:24:15'),(55,14,NULL,'客户分级变更申请（待店长审批）','Ngorn Veth 申请将客户「nanny next store to T&Y」的分级调整为 C级潜力普通客户','approval','customer_level_change_request',4,'internal',0,'2026-12-09 06:24:39'),(56,14,NULL,'客户分级变更申请（待店长审批）','Ngorn Veth 申请将客户「Thierry dudouet」的分级调整为 D级低价值/风险客户','approval','customer_level_change_request',5,'internal',0,'2026-12-09 08:58:51'),(57,14,NULL,'客户分级变更申请（待店长审批）','Ngorn Veth 申请将客户「Mr.Michell」的分级调整为 D级低价值/风险客户','approval','customer_level_change_request',3,'internal',0,'2026-12-11 01:34:12'),(58,14,NULL,'客户分级变更申请（待店长审批）','Ngorn Veth 申请将客户「Mr.Michell」的分级调整为 C级潜力普通客户','approval','customer_level_change_request',3,'internal',0,'2026-12-11 01:34:37'),(59,13,NULL,'审批结果通知：客户分级变更申请','客户分级变更申请「CUS0016」已通过','approval','customer_level',3,'internal',0,'2026-12-11 11:03:52'),(60,13,NULL,'审批结果通知：客户分级变更申请','客户分级变更申请「CUS0018」已通过','approval','customer_level',5,'internal',0,'2026-12-11 11:03:57'),(61,13,NULL,'审批结果通知：客户分级变更申请','客户分级变更申请「CUS0017」已通过','approval','customer_level',4,'internal',0,'2026-12-11 11:03:59'),(134,15,NULL,'线索已移交给你','线索「July Cafe」（LD20261208-0001）已移交给你跟进，请及时处理。','lead','lead',2,'internal',1,'2026-12-15 08:49:02');
/*!40000 ALTER TABLE `notifications` ENABLE KEYS */;

--
-- Table structure for table `payment_plans`
--

DROP TABLE IF EXISTS `payment_plans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payment_plans` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `contract_id` bigint unsigned NOT NULL,
  `seq` int NOT NULL DEFAULT '1',
  `name` varchar(80) NOT NULL,
  `ratio` decimal(5,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `due_date` date DEFAULT NULL,
  `received_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `paid_at` datetime DEFAULT NULL,
  `confirmed_by` bigint unsigned DEFAULT NULL,
  `confirmed_by_name` varchar(80) DEFAULT NULL,
  `confirmed_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_plans_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `payment_plans`
--

/*!40000 ALTER TABLE `payment_plans` DISABLE KEYS */;
/*!40000 ALTER TABLE `payment_plans` ENABLE KEYS */;

--
-- Table structure for table `permissions`
--

DROP TABLE IF EXISTS `permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `permissions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(180) NOT NULL,
  `type` varchar(10) NOT NULL DEFAULT 'api',
  `module` varchar(40) NOT NULL DEFAULT '',
  `name` varchar(160) NOT NULL DEFAULT '',
  `method` varchar(10) DEFAULT NULL,
  `path` varchar(180) DEFAULT NULL,
  `default_roles` json DEFAULT NULL,
  `sort` int NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_permissions_code` (`code`),
  KEY `idx_permissions_type` (`type`),
  KEY `idx_permissions_module` (`module`)
) ENGINE=InnoDB AUTO_INCREMENT=18651 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `permissions`
--

/*!40000 ALTER TABLE `permissions` DISABLE KEYS */;
INSERT INTO `permissions` VALUES (1,'page:dashboard','page','dashboard','概览',NULL,NULL,NULL,0,'2026-12-01 18:42:39','2026-12-01 18:42:39'),(3,'page:customers','page','customers','客户档案',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',1,'2026-12-01 18:42:39','2026-12-01 18:42:39'),(5,'page:sales','page','sales','门店销售',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',5,'2026-12-01 18:42:39','2026-12-11 04:07:27'),(7,'page:projects','page','projects','项目工单',NULL,NULL,'[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\", \"finance\"]',7,'2026-12-01 18:42:39','2026-12-15 12:55:23'),(9,'page:aftersales','page','aftersales','售后服务',NULL,NULL,'[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\", \"finance\"]',8,'2026-12-01 18:42:39','2026-12-15 12:55:23'),(11,'page:inventory','page','inventory','库存领料',NULL,NULL,'[\"store_manager\", \"store_clerk\", \"warehouse\"]',9,'2026-12-01 18:42:39','2026-12-15 08:13:00'),(13,'page:finance','page','finance','财务应收',NULL,NULL,'[\"store_manager\", \"finance\"]',10,'2026-12-01 18:42:39','2026-12-15 08:13:00'),(15,'page:master','page','master','主数据',NULL,NULL,'[]',13,'2026-12-01 18:42:39','2026-12-13 20:23:42'),(17,'page:pdm','page','pdm','产品数据',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',14,'2026-12-01 18:42:39','2026-12-15 12:18:40'),(19,'page:users','page','users','账号管理',NULL,NULL,'[]',15,'2026-12-01 18:42:39','2026-12-13 20:23:42'),(21,'page:roles','page','roles','权限管理',NULL,NULL,'[]',16,'2026-12-01 18:42:39','2026-12-13 20:23:42'),(23,'page:agent','page','agent','AI 助手',NULL,NULL,NULL,17,'2026-12-01 18:42:40','2026-12-13 20:23:42'),(25,'page:notifications','page','notifications','消息中心',NULL,NULL,NULL,18,'2026-12-01 18:42:40','2026-12-13 20:23:42'),(27,'api:GET /pv/api/erp/audit-logs','api','audit-logs','audit-logs GET /pv/api/erp/audit-logs','GET','/pv/api/erp/audit-logs',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(29,'api:POST /pv/api/erp/files','api','files','files POST /pv/api/erp/files','POST','/pv/api/erp/files',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(31,'api:GET /pv/api/erp/files','api','files','files GET /pv/api/erp/files','GET','/pv/api/erp/files',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(33,'api:GET /pv/api/erp/auth/me','api','auth','账号与权限 GET /pv/api/erp/auth/me','GET','/pv/api/erp/auth/me',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(35,'api:GET /pv/api/erp/auth/my-permissions','api','auth','账号与权限 GET /pv/api/erp/auth/my-permissions','GET','/pv/api/erp/auth/my-permissions',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(37,'api:POST /pv/api/erp/auth/logout','api','auth','账号与权限 POST /pv/api/erp/auth/logout','POST','/pv/api/erp/auth/logout',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(39,'api:POST /pv/api/erp/auth/password','api','auth','账号与权限 POST /pv/api/erp/auth/password','POST','/pv/api/erp/auth/password',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(41,'api:GET /pv/api/erp/auth/permissions','api','auth','账号与权限 GET /pv/api/erp/auth/permissions','GET','/pv/api/erp/auth/permissions','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(43,'api:PUT /pv/api/erp/auth/permissions','api','auth','账号与权限 PUT /pv/api/erp/auth/permissions','PUT','/pv/api/erp/auth/permissions','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(45,'api:GET /pv/api/erp/auth/users','api','auth','账号与权限 GET /pv/api/erp/auth/users','GET','/pv/api/erp/auth/users','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(47,'api:POST /pv/api/erp/auth/users','api','auth','账号与权限 POST /pv/api/erp/auth/users','POST','/pv/api/erp/auth/users','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(49,'api:PATCH /pv/api/erp/auth/users/:id','api','auth','账号与权限 PATCH /pv/api/erp/auth/users/:id','PATCH','/pv/api/erp/auth/users/:id','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(51,'api:DELETE /pv/api/erp/auth/users/:id','api','auth','账号与权限 DELETE /pv/api/erp/auth/users/:id','DELETE','/pv/api/erp/auth/users/:id','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(53,'api:POST /pv/api/erp/auth/users/:id/delete-code','api','auth','账号与权限 POST /pv/api/erp/auth/users/:id/delete-code','POST','/pv/api/erp/auth/users/:id/delete-code','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(55,'api:DELETE /pv/api/erp/auth/users/:id/hard','api','auth','账号与权限 DELETE /pv/api/erp/auth/users/:id/hard','DELETE','/pv/api/erp/auth/users/:id/hard','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(57,'api:GET /pv/api/erp/auth/roles','api','auth','账号与权限 GET /pv/api/erp/auth/roles','GET','/pv/api/erp/auth/roles',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(59,'api:GET /pv/api/erp/master/options','api','master','主数据 GET /pv/api/erp/master/options','GET','/pv/api/erp/master/options',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(61,'api:GET /pv/api/erp/master/:resource','api','master','主数据 GET /pv/api/erp/master/:resource','GET','/pv/api/erp/master/:resource','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(63,'api:GET /pv/api/erp/master/:resource/:id','api','master','主数据 GET /pv/api/erp/master/:resource/:id','GET','/pv/api/erp/master/:resource/:id','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(65,'api:POST /pv/api/erp/master/:resource','api','master','主数据 POST /pv/api/erp/master/:resource','POST','/pv/api/erp/master/:resource','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(67,'api:PATCH /pv/api/erp/master/:resource/:id','api','master','主数据 PATCH /pv/api/erp/master/:resource/:id','PATCH','/pv/api/erp/master/:resource/:id','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(69,'api:DELETE /pv/api/erp/master/:resource/:id','api','master','主数据 DELETE /pv/api/erp/master/:resource/:id','DELETE','/pv/api/erp/master/:resource/:id','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(71,'api:GET /pv/api/erp/pdm/products','api','pdm','产品数据 GET /pv/api/erp/pdm/products','GET','/pv/api/erp/pdm/products',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(73,'api:GET /pv/api/erp/pdm/products/:id','api','pdm','产品数据 GET /pv/api/erp/pdm/products/:id','GET','/pv/api/erp/pdm/products/:id',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(75,'api:GET /pv/api/erp/pdm/packages','api','pdm','产品数据 GET /pv/api/erp/pdm/packages','GET','/pv/api/erp/pdm/packages',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(77,'api:GET /pv/api/erp/pdm/combinations','api','pdm','产品数据 GET /pv/api/erp/pdm/combinations','GET','/pv/api/erp/pdm/combinations',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(79,'api:GET /pv/api/erp/pdm/packages/:id/expand','api','pdm','产品数据 GET /pv/api/erp/pdm/packages/:id/expand','GET','/pv/api/erp/pdm/packages/:id/expand',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(81,'api:POST /pv/api/erp/pdm/products','api','pdm','产品数据 POST /pv/api/erp/pdm/products','POST','/pv/api/erp/pdm/products','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(83,'api:PATCH /pv/api/erp/pdm/products/:id','api','pdm','产品数据 PATCH /pv/api/erp/pdm/products/:id','PATCH','/pv/api/erp/pdm/products/:id','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(85,'api:PUT /pv/api/erp/pdm/products/:id/bom','api','pdm','产品数据 PUT /pv/api/erp/pdm/products/:id/bom','PUT','/pv/api/erp/pdm/products/:id/bom','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(87,'api:PUT /pv/api/erp/pdm/products/:id/combination','api','pdm','产品数据 PUT /pv/api/erp/pdm/products/:id/combination','PUT','/pv/api/erp/pdm/products/:id/combination','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(89,'api:POST /pv/api/erp/pdm/products/:id/status','api','pdm','产品数据 POST /pv/api/erp/pdm/products/:id/status','POST','/pv/api/erp/pdm/products/:id/status','[\"admin\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(91,'api:GET /pv/api/erp/project/customers','api','project','项目/客户 GET /pv/api/erp/project/customers','GET','/pv/api/erp/project/customers','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(93,'api:POST /pv/api/erp/project/customers','api','project','项目/客户 POST /pv/api/erp/project/customers','POST','/pv/api/erp/project/customers','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(95,'api:PATCH /pv/api/erp/project/customers/:id','api','project','项目/客户 PATCH /pv/api/erp/project/customers/:id','PATCH','/pv/api/erp/project/customers/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(97,'api:GET /pv/api/erp/project/projects','api','project','项目/客户 GET /pv/api/erp/project/projects','GET','/pv/api/erp/project/projects',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(99,'api:GET /pv/api/erp/project/dashboard','api','project','项目/客户 GET /pv/api/erp/project/dashboard','GET','/pv/api/erp/project/dashboard',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(101,'api:POST /pv/api/erp/project/opportunities','api','project','项目/客户 POST /pv/api/erp/project/opportunities','POST','/pv/api/erp/project/opportunities','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(103,'api:PATCH /pv/api/erp/project/projects/:id','api','project','项目/客户 PATCH /pv/api/erp/project/projects/:id','PATCH','/pv/api/erp/project/projects/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(105,'api:GET /pv/api/erp/project/projects/:id','api','project','项目/客户 GET /pv/api/erp/project/projects/:id','GET','/pv/api/erp/project/projects/:id',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(107,'api:POST /pv/api/erp/project/projects/:id/survey','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/survey','POST','/pv/api/erp/project/projects/:id/survey','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(109,'api:POST /pv/api/erp/project/projects/:id/survey/submit','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/survey/submit','POST','/pv/api/erp/project/projects/:id/survey/submit','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(111,'api:POST /pv/api/erp/project/projects/:id/quotes','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/quotes','POST','/pv/api/erp/project/projects/:id/quotes','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(113,'api:POST /pv/api/erp/project/projects/:id/quotes/:quoteId/approve','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/quotes/:quoteId/approve','POST','/pv/api/erp/project/projects/:id/quotes/:quoteId/approve','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(115,'api:POST /pv/api/erp/project/projects/:id/contract','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/contract','POST','/pv/api/erp/project/projects/:id/contract','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(117,'api:POST /pv/api/erp/project/projects/:id/construction','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/construction','POST','/pv/api/erp/project/projects/:id/construction','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(119,'api:POST /pv/api/erp/project/projects/:id/construction/logs','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/construction/logs','POST','/pv/api/erp/project/projects/:id/construction/logs','[\"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(121,'api:POST /pv/api/erp/project/projects/:id/construction/complete','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/construction/complete','POST','/pv/api/erp/project/projects/:id/construction/complete','[\"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(123,'api:POST /pv/api/erp/project/projects/:id/acceptance','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/acceptance','POST','/pv/api/erp/project/projects/:id/acceptance','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(125,'api:GET /pv/api/erp/sales/orders','api','sales','销售 GET /pv/api/erp/sales/orders','GET','/pv/api/erp/sales/orders','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(127,'api:GET /pv/api/erp/sales/orders/:id','api','sales','销售 GET /pv/api/erp/sales/orders/:id','GET','/pv/api/erp/sales/orders/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(129,'api:POST /pv/api/erp/sales/orders','api','sales','销售 POST /pv/api/erp/sales/orders','POST','/pv/api/erp/sales/orders','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(131,'api:POST /pv/api/erp/sales/orders/from-quote','api','sales','销售 POST /pv/api/erp/sales/orders/from-quote','POST','/pv/api/erp/sales/orders/from-quote','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(133,'api:POST /pv/api/erp/sales/orders/:id/confirm','api','sales','销售 POST /pv/api/erp/sales/orders/:id/confirm','POST','/pv/api/erp/sales/orders/:id/confirm','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(135,'api:POST /pv/api/erp/sales/orders/:id/cancel','api','sales','销售 POST /pv/api/erp/sales/orders/:id/cancel','POST','/pv/api/erp/sales/orders/:id/cancel','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-15 09:05:28'),(137,'api:GET /pv/api/erp/sales/summary','api','sales','销售 GET /pv/api/erp/sales/summary','GET','/pv/api/erp/sales/summary','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(139,'api:GET /pv/api/erp/inventory/stocks','api','inventory','库存 GET /pv/api/erp/inventory/stocks','GET','/pv/api/erp/inventory/stocks','[\"store_manager\", \"store_clerk\", \"warehouse\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(141,'api:POST /pv/api/erp/inventory/stocks/adjust','api','inventory','库存 POST /pv/api/erp/inventory/stocks/adjust','POST','/pv/api/erp/inventory/stocks/adjust','[\"admin\", \"store_manager\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 09:45:38'),(143,'api:POST /pv/api/erp/inventory/precheck','api','inventory','库存 POST /pv/api/erp/inventory/precheck','POST','/pv/api/erp/inventory/precheck','[\"store_manager\", \"store_clerk\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(145,'api:GET /pv/api/erp/inventory/low-stock','api','inventory','库存 GET /pv/api/erp/inventory/low-stock','GET','/pv/api/erp/inventory/low-stock','[\"store_manager\", \"store_clerk\", \"warehouse\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(147,'api:GET /pv/api/erp/inventory/issues','api','inventory','库存 GET /pv/api/erp/inventory/issues','GET','/pv/api/erp/inventory/issues','[\"store_manager\", \"store_clerk\", \"warehouse\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(149,'api:POST /pv/api/erp/inventory/issues','api','inventory','库存 POST /pv/api/erp/inventory/issues','POST','/pv/api/erp/inventory/issues','[\"store_manager\", \"store_clerk\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(151,'api:POST /pv/api/erp/inventory/issues/:id/approve','api','inventory','库存 POST /pv/api/erp/inventory/issues/:id/approve','POST','/pv/api/erp/inventory/issues/:id/approve','[\"admin\", \"store_manager\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 09:45:38'),(153,'api:POST /pv/api/erp/inventory/issues/:id/out','api','inventory','库存 POST /pv/api/erp/inventory/issues/:id/out','POST','/pv/api/erp/inventory/issues/:id/out','[\"admin\", \"store_manager\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 09:45:38'),(155,'api:POST /pv/api/erp/inventory/issues/:id/return','api','inventory','库存 POST /pv/api/erp/inventory/issues/:id/return','POST','/pv/api/erp/inventory/issues/:id/return','[\"admin\", \"store_manager\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 09:45:38'),(157,'api:GET /pv/api/erp/inventory/movements','api','inventory','库存 GET /pv/api/erp/inventory/movements','GET','/pv/api/erp/inventory/movements','[\"admin\", \"store_manager\", \"warehouse\"]',0,'2026-12-01 18:42:40','2026-12-15 09:45:38'),(159,'api:GET /pv/api/erp/finance/receivables','api','finance','财务 GET /pv/api/erp/finance/receivables','GET','/pv/api/erp/finance/receivables','[\"store_manager\", \"finance\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(161,'api:GET /pv/api/erp/finance/receipts','api','finance','财务 GET /pv/api/erp/finance/receipts','GET','/pv/api/erp/finance/receipts','[\"store_manager\", \"finance\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(163,'api:POST /pv/api/erp/finance/receipts','api','finance','财务 POST /pv/api/erp/finance/receipts','POST','/pv/api/erp/finance/receipts','[\"store_manager\", \"finance\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(165,'api:GET /pv/api/erp/finance/projects/:id','api','finance','财务 GET /pv/api/erp/finance/projects/:id','GET','/pv/api/erp/finance/projects/:id','[\"store_manager\", \"store_clerk\", \"finance\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(167,'api:GET /pv/api/erp/finance/summary','api','finance','财务 GET /pv/api/erp/finance/summary','GET','/pv/api/erp/finance/summary','[\"store_manager\", \"finance\"]',0,'2026-12-01 18:42:40','2026-12-15 08:13:01'),(169,'api:GET /pv/api/erp/aftersales/summary','api','aftersales','售后 GET /pv/api/erp/aftersales/summary','GET','/pv/api/erp/aftersales/summary','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(171,'api:GET /pv/api/erp/aftersales/engineers','api','aftersales','售后 GET /pv/api/erp/aftersales/engineers','GET','/pv/api/erp/aftersales/engineers','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(173,'api:GET /pv/api/erp/aftersales/requests','api','aftersales','售后 GET /pv/api/erp/aftersales/requests','GET','/pv/api/erp/aftersales/requests','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(175,'api:GET /pv/api/erp/aftersales/requests/:id','api','aftersales','售后 GET /pv/api/erp/aftersales/requests/:id','GET','/pv/api/erp/aftersales/requests/:id','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(177,'api:POST /pv/api/erp/aftersales/requests','api','aftersales','售后 POST /pv/api/erp/aftersales/requests','POST','/pv/api/erp/aftersales/requests','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(179,'api:POST /pv/api/erp/aftersales/requests/:id/assign','api','aftersales','售后 POST /pv/api/erp/aftersales/requests/:id/assign','POST','/pv/api/erp/aftersales/requests/:id/assign','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(181,'api:GET /pv/api/erp/aftersales/orders','api','aftersales','售后 GET /pv/api/erp/aftersales/orders','GET','/pv/api/erp/aftersales/orders','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(183,'api:GET /pv/api/erp/aftersales/orders/:id','api','aftersales','售后 GET /pv/api/erp/aftersales/orders/:id','GET','/pv/api/erp/aftersales/orders/:id','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(185,'api:POST /pv/api/erp/aftersales/orders/:id/start','api','aftersales','售后 POST /pv/api/erp/aftersales/orders/:id/start','POST','/pv/api/erp/aftersales/orders/:id/start','[\"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(187,'api:POST /pv/api/erp/aftersales/orders/:id/complete','api','aftersales','售后 POST /pv/api/erp/aftersales/orders/:id/complete','POST','/pv/api/erp/aftersales/orders/:id/complete','[\"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(189,'api:POST /pv/api/erp/aftersales/orders/:id/visits','api','aftersales','售后 POST /pv/api/erp/aftersales/orders/:id/visits','POST','/pv/api/erp/aftersales/orders/:id/visits','[\"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(191,'api:GET /pv/api/erp/aftersales/claims','api','aftersales','售后 GET /pv/api/erp/aftersales/claims','GET','/pv/api/erp/aftersales/claims','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(193,'api:POST /pv/api/erp/aftersales/claims','api','aftersales','售后 POST /pv/api/erp/aftersales/claims','POST','/pv/api/erp/aftersales/claims','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(195,'api:POST /pv/api/erp/aftersales/claims/:id/review','api','aftersales','售后 POST /pv/api/erp/aftersales/claims/:id/review','POST','/pv/api/erp/aftersales/claims/:id/review','[\"store_manager\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(197,'api:GET /pv/api/erp/aftersales/feedback','api','aftersales','售后 GET /pv/api/erp/aftersales/feedback','GET','/pv/api/erp/aftersales/feedback','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(199,'api:POST /pv/api/erp/aftersales/feedback','api','aftersales','售后 POST /pv/api/erp/aftersales/feedback','POST','/pv/api/erp/aftersales/feedback','[\"store_manager\", \"store_clerk\"]',0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(201,'api:GET /pv/api/erp/notifications','api','notifications','notifications GET /pv/api/erp/notifications','GET','/pv/api/erp/notifications',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(203,'api:GET /pv/api/erp/notifications/unread-count','api','notifications','notifications GET /pv/api/erp/notifications/unread-count','GET','/pv/api/erp/notifications/unread-count',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(205,'api:POST /pv/api/erp/notifications/read-all','api','notifications','notifications POST /pv/api/erp/notifications/read-all','POST','/pv/api/erp/notifications/read-all',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(207,'api:POST /pv/api/erp/notifications/:id/read','api','notifications','notifications POST /pv/api/erp/notifications/:id/read','POST','/pv/api/erp/notifications/:id/read',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(209,'api:POST /pv/api/erp/agent/chat','api','agent','AI 助手 POST /pv/api/erp/agent/chat','POST','/pv/api/erp/agent/chat',NULL,0,'2026-12-01 18:42:40','2026-12-01 18:42:40'),(1010,'api:GET /pv/api/erp/aftersales/customers','api','aftersales','售后 GET /pv/api/erp/aftersales/customers','GET','/pv/api/erp/aftersales/customers','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-02 02:01:04','2026-12-02 02:01:04'),(1013,'api:GET /pv/api/erp/aftersales/customers/:id/warranty','api','aftersales','售后 GET /pv/api/erp/aftersales/customers/:id/warranty','GET','/pv/api/erp/aftersales/customers/:id/warranty','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\", \"construction_captain\"]',0,'2026-12-02 02:01:04','2026-12-02 02:01:04'),(2005,'api:DELETE /pv/api/erp/project/customers/:id','api','project','项目/客户 DELETE /pv/api/erp/project/customers/:id','DELETE','/pv/api/erp/project/customers/:id','[\"admin\"]',0,'2026-12-02 03:17:39','2026-12-02 03:17:39'),(2216,'api:GET /pv/api/erp/project/customers/:id/orders','api','project','项目/客户 GET /pv/api/erp/project/customers/:id/orders','GET','/pv/api/erp/project/customers/:id/orders','[\"store_manager\", \"store_clerk\"]',0,'2026-12-02 03:29:23','2026-12-02 03:29:23'),(3749,'api:POST /pv/api/erp/project/customers/:id/delete-request','api','project','项目/客户 POST /pv/api/erp/project/customers/:id/delete-request','POST','/pv/api/erp/project/customers/:id/delete-request','[\"store_clerk\", \"store_manager\"]',0,'2026-12-07 07:08:57','2026-12-07 09:06:46'),(3752,'api:GET /pv/api/erp/project/customer-delete-requests','api','project','项目/客户 GET /pv/api/erp/project/customer-delete-requests','GET','/pv/api/erp/project/customer-delete-requests','[\"store_manager\"]',0,'2026-12-07 07:08:57','2026-12-07 07:08:57'),(3754,'api:POST /pv/api/erp/project/customer-delete-requests/:id/approve','api','project','项目/客户 POST /pv/api/erp/project/customer-delete-requests/:id/approve','POST','/pv/api/erp/project/customer-delete-requests/:id/approve','[\"store_manager\"]',0,'2026-12-07 07:08:57','2026-12-07 07:08:57'),(3757,'api:POST /pv/api/erp/project/customer-delete-requests/:id/reject','api','project','项目/客户 POST /pv/api/erp/project/customer-delete-requests/:id/reject','POST','/pv/api/erp/project/customer-delete-requests/:id/reject','[\"store_manager\"]',0,'2026-12-07 07:08:57','2026-12-07 07:08:57'),(4109,'page:customer-levels','page','customers','商机等级',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',2,'2026-12-07 09:06:46','2026-12-13 11:46:04'),(4111,'page:leads','page','project','线索管理',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',3,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4217,'api:GET /pv/api/erp/project/customer-owners','api','project','项目/客户 GET /pv/api/erp/project/customer-owners','GET','/pv/api/erp/project/customer-owners','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4219,'api:GET /pv/api/erp/project/customer-level-change-requests','api','project','项目/客户 GET /pv/api/erp/project/customer-level-change-requests','GET','/pv/api/erp/project/customer-level-change-requests','[\"store_manager\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4221,'api:POST /pv/api/erp/project/customer-level-change-requests/:id/approve','api','project','项目/客户 POST /pv/api/erp/project/customer-level-change-requests/:id/approve','POST','/pv/api/erp/project/customer-level-change-requests/:id/approve','[\"store_manager\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4223,'api:POST /pv/api/erp/project/customer-level-change-requests/:id/reject','api','project','项目/客户 POST /pv/api/erp/project/customer-level-change-requests/:id/reject','POST','/pv/api/erp/project/customer-level-change-requests/:id/reject','[\"store_manager\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4225,'api:GET /pv/api/erp/project/customer-owner-change-requests','api','project','项目/客户 GET /pv/api/erp/project/customer-owner-change-requests','GET','/pv/api/erp/project/customer-owner-change-requests','[\"admin\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4227,'api:POST /pv/api/erp/project/customer-owner-change-requests/:id/approve','api','project','项目/客户 POST /pv/api/erp/project/customer-owner-change-requests/:id/approve','POST','/pv/api/erp/project/customer-owner-change-requests/:id/approve','[\"admin\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4229,'api:POST /pv/api/erp/project/customer-owner-change-requests/:id/reject','api','project','项目/客户 POST /pv/api/erp/project/customer-owner-change-requests/:id/reject','POST','/pv/api/erp/project/customer-owner-change-requests/:id/reject','[\"admin\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4231,'api:GET /pv/api/erp/project/customer-levels','api','project','项目/客户 GET /pv/api/erp/project/customer-levels','GET','/pv/api/erp/project/customer-levels','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4233,'api:GET /pv/api/erp/project/customer-levels/options','api','project','项目/客户 GET /pv/api/erp/project/customer-levels/options','GET','/pv/api/erp/project/customer-levels/options','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4235,'api:POST /pv/api/erp/project/customer-levels','api','project','项目/客户 POST /pv/api/erp/project/customer-levels','POST','/pv/api/erp/project/customer-levels','[\"admin\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4237,'api:PATCH /pv/api/erp/project/customer-levels/:id','api','project','项目/客户 PATCH /pv/api/erp/project/customer-levels/:id','PATCH','/pv/api/erp/project/customer-levels/:id','[\"admin\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4239,'api:DELETE /pv/api/erp/project/customer-levels/:id','api','project','项目/客户 DELETE /pv/api/erp/project/customer-levels/:id','DELETE','/pv/api/erp/project/customer-levels/:id','[\"admin\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4241,'api:GET /pv/api/erp/project/leads','api','project','项目/客户 GET /pv/api/erp/project/leads','GET','/pv/api/erp/project/leads','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:46','2026-12-07 09:06:46'),(4243,'api:GET /pv/api/erp/project/leads/owners','api','project','项目/客户 GET /pv/api/erp/project/leads/owners','GET','/pv/api/erp/project/leads/owners','[\"store_manager\", \"store_clerk\", \"admin\"]',0,'2026-12-07 09:06:47','2026-12-15 09:58:50'),(4245,'api:POST /pv/api/erp/project/leads','api','project','项目/客户 POST /pv/api/erp/project/leads','POST','/pv/api/erp/project/leads','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:47','2026-12-07 09:06:47'),(4247,'api:GET /pv/api/erp/project/leads/:id','api','project','项目/客户 GET /pv/api/erp/project/leads/:id','GET','/pv/api/erp/project/leads/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:47','2026-12-07 09:06:47'),(4249,'api:PATCH /pv/api/erp/project/leads/:id','api','project','项目/客户 PATCH /pv/api/erp/project/leads/:id','PATCH','/pv/api/erp/project/leads/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:47','2026-12-07 09:06:47'),(4251,'api:POST /pv/api/erp/project/leads/:id/followups','api','project','项目/客户 POST /pv/api/erp/project/leads/:id/followups','POST','/pv/api/erp/project/leads/:id/followups','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:47','2026-12-07 09:06:47'),(4253,'api:POST /pv/api/erp/project/leads/:id/convert','api','project','项目/客户 POST /pv/api/erp/project/leads/:id/convert','POST','/pv/api/erp/project/leads/:id/convert','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 09:06:47','2026-12-07 09:06:47'),(4391,'page:targets','page','targets','门店目标',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',11,'2026-12-07 10:01:00','2026-12-13 20:23:42'),(4553,'api:GET /pv/api/erp/project/monthly-targets/summary','api','project','项目/客户 GET /pv/api/erp/project/monthly-targets/summary','GET','/pv/api/erp/project/monthly-targets/summary',NULL,0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4555,'api:GET /pv/api/erp/project/monthly-targets/export','api','project','项目/客户 GET /pv/api/erp/project/monthly-targets/export','GET','/pv/api/erp/project/monthly-targets/export','[\"admin\", \"store_manager\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4557,'api:GET /pv/api/erp/project/monthly-targets','api','project','项目/客户 GET /pv/api/erp/project/monthly-targets','GET','/pv/api/erp/project/monthly-targets','[\"admin\", \"store_manager\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4559,'api:POST /pv/api/erp/project/monthly-targets','api','project','项目/客户 POST /pv/api/erp/project/monthly-targets','POST','/pv/api/erp/project/monthly-targets','[\"admin\", \"store_manager\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4561,'api:PATCH /pv/api/erp/project/monthly-targets/:id','api','project','项目/客户 PATCH /pv/api/erp/project/monthly-targets/:id','PATCH','/pv/api/erp/project/monthly-targets/:id','[\"admin\", \"store_manager\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4563,'api:DELETE /pv/api/erp/project/monthly-targets/:id','api','project','项目/客户 DELETE /pv/api/erp/project/monthly-targets/:id','DELETE','/pv/api/erp/project/monthly-targets/:id','[\"admin\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4565,'api:GET /pv/api/erp/project/target-settings','api','project','项目/客户 GET /pv/api/erp/project/target-settings','GET','/pv/api/erp/project/target-settings','[\"admin\", \"store_manager\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4567,'api:PATCH /pv/api/erp/project/target-settings/conversion-rules/:id','api','project','项目/客户 PATCH /pv/api/erp/project/target-settings/conversion-rules/:id','PATCH','/pv/api/erp/project/target-settings/conversion-rules/:id','[\"admin\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4569,'api:POST /pv/api/erp/project/target-settings/status-rules','api','project','项目/客户 POST /pv/api/erp/project/target-settings/status-rules','POST','/pv/api/erp/project/target-settings/status-rules','[\"admin\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4571,'api:PATCH /pv/api/erp/project/target-settings/status-rules/:id','api','project','项目/客户 PATCH /pv/api/erp/project/target-settings/status-rules/:id','PATCH','/pv/api/erp/project/target-settings/status-rules/:id','[\"admin\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4573,'api:DELETE /pv/api/erp/project/target-settings/status-rules/:id','api','project','项目/客户 DELETE /pv/api/erp/project/target-settings/status-rules/:id','DELETE','/pv/api/erp/project/target-settings/status-rules/:id','[\"admin\"]',0,'2026-12-07 10:01:00','2026-12-07 10:01:00'),(4804,'api:POST /pv/api/erp/project/leads/:id/claim','api','project','项目/客户 POST /pv/api/erp/project/leads/:id/claim','POST','/pv/api/erp/project/leads/:id/claim','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 10:26:37','2026-12-07 13:01:05'),(5398,'api:DELETE /pv/api/erp/project/leads/:id','api','project','项目/客户 DELETE /pv/api/erp/project/leads/:id','DELETE','/pv/api/erp/project/leads/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-07 13:01:05','2026-12-07 13:01:05'),(6333,'api:POST /pv/api/erp/project/monthly-targets/staff','api','project','项目/客户 POST /pv/api/erp/project/monthly-targets/staff','POST','/pv/api/erp/project/monthly-targets/staff','[\"admin\", \"store_manager\"]',0,'2026-12-07 14:08:50','2026-12-07 14:08:50'),(6459,'page:approvals','page','approvals','审批管理',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',12,'2026-12-07 17:28:45','2026-12-13 20:23:42'),(6648,'api:GET /pv/api/erp/approvals','api','approvals','approvals GET /pv/api/erp/approvals','GET','/pv/api/erp/approvals',NULL,0,'2026-12-07 17:28:45','2026-12-07 17:28:45'),(6651,'api:POST /pv/api/erp/approvals/:bizType/:bizId/approve','api','approvals','approvals POST /pv/api/erp/approvals/:bizType/:bizId/approve','POST','/pv/api/erp/approvals/:bizType/:bizId/approve','[\"admin\", \"store_manager\"]',0,'2026-12-07 17:28:45','2026-12-07 17:28:45'),(6653,'api:POST /pv/api/erp/approvals/:bizType/:bizId/reject','api','approvals','approvals POST /pv/api/erp/approvals/:bizType/:bizId/reject','POST','/pv/api/erp/approvals/:bizType/:bizId/reject','[\"admin\", \"store_manager\"]',0,'2026-12-07 17:28:45','2026-12-07 17:28:45'),(6655,'api:GET /pv/api/erp/approval-flows','api','approval-flows','approval-flows GET /pv/api/erp/approval-flows','GET','/pv/api/erp/approval-flows','[\"admin\"]',0,'2026-12-07 17:28:45','2026-12-07 17:28:45'),(6657,'api:POST /pv/api/erp/approval-flows','api','approval-flows','approval-flows POST /pv/api/erp/approval-flows','POST','/pv/api/erp/approval-flows','[\"admin\"]',0,'2026-12-07 17:28:45','2026-12-07 17:28:45'),(6659,'api:PATCH /pv/api/erp/approval-flows/:id','api','approval-flows','approval-flows PATCH /pv/api/erp/approval-flows/:id','PATCH','/pv/api/erp/approval-flows/:id','[\"admin\"]',0,'2026-12-07 17:28:45','2026-12-07 17:28:45'),(6661,'api:PATCH /pv/api/erp/approval-flows/:id/toggle','api','approval-flows','approval-flows PATCH /pv/api/erp/approval-flows/:id/toggle','PATCH','/pv/api/erp/approval-flows/:id/toggle','[\"admin\"]',0,'2026-12-07 17:28:46','2026-12-07 17:28:46'),(6953,'api:PATCH /pv/api/erp/project/target-settings/equivalent','api','project','项目/客户 PATCH /pv/api/erp/project/target-settings/equivalent','PATCH','/pv/api/erp/project/target-settings/equivalent','[\"admin\"]',0,'2026-12-08 03:47:21','2026-12-08 03:47:21'),(7556,'api:GET /pv/api/erp/project/projects/:id/structural-quote','api','project','项目/客户 GET /pv/api/erp/project/projects/:id/structural-quote','GET','/pv/api/erp/project/projects/:id/structural-quote','[\"store_manager\", \"electrical_engineer\", \"structural_engineer\"]',0,'2026-12-08 10:26:50','2026-12-08 10:26:50'),(7559,'api:PUT /pv/api/erp/project/projects/:id/structural-quote','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/structural-quote','PUT','/pv/api/erp/project/projects/:id/structural-quote','[\"structural_engineer\"]',0,'2026-12-08 10:26:50','2026-12-11 04:07:28'),(7561,'api:POST /pv/api/erp/project/projects/:id/structural-quote/submit','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/structural-quote/submit','POST','/pv/api/erp/project/projects/:id/structural-quote/submit','[\"structural_engineer\"]',0,'2026-12-08 10:26:51','2026-12-11 04:07:28'),(7563,'api:POST /pv/api/erp/project/projects/:id/structural-quote/approve','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/structural-quote/approve','POST','/pv/api/erp/project/projects/:id/structural-quote/approve','[\"store_manager\"]',0,'2026-12-08 10:26:51','2026-12-08 10:26:51'),(7565,'api:POST /pv/api/erp/project/projects/:id/structural-quote/reject','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/structural-quote/reject','POST','/pv/api/erp/project/projects/:id/structural-quote/reject','[\"store_manager\"]',0,'2026-12-08 10:26:51','2026-12-08 10:26:51'),(8697,'page:prospects','page','project','商机管理',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',4,'2026-12-11 04:07:27','2026-12-11 04:07:27'),(8797,'api:PATCH /pv/api/erp/project/customers/:id/status','api','project','项目/客户 PATCH /pv/api/erp/project/customers/:id/status','PATCH','/pv/api/erp/project/customers/:id/status','[\"store_manager\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8801,'api:GET /pv/api/erp/project/customer-refunds','api','project','项目/客户 GET /pv/api/erp/project/customer-refunds','GET','/pv/api/erp/project/customer-refunds','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8803,'api:POST /pv/api/erp/project/customer-refunds','api','project','项目/客户 POST /pv/api/erp/project/customer-refunds','POST','/pv/api/erp/project/customer-refunds','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8805,'api:POST /pv/api/erp/project/customer-refunds/:id/approve','api','project','项目/客户 POST /pv/api/erp/project/customer-refunds/:id/approve','POST','/pv/api/erp/project/customer-refunds/:id/approve','[\"store_manager\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8807,'api:POST /pv/api/erp/project/customer-refunds/:id/reject','api','project','项目/客户 POST /pv/api/erp/project/customer-refunds/:id/reject','POST','/pv/api/erp/project/customer-refunds/:id/reject','[\"store_manager\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8809,'api:POST /pv/api/erp/project/customer-refunds/:id/complete','api','project','项目/客户 POST /pv/api/erp/project/customer-refunds/:id/complete','POST','/pv/api/erp/project/customer-refunds/:id/complete','[\"admin\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8847,'api:GET /pv/api/erp/project/leads/quiz-stats','api','project','项目/客户 GET /pv/api/erp/project/leads/quiz-stats','GET','/pv/api/erp/project/leads/quiz-stats','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8863,'api:POST /pv/api/erp/project/leads/:id/qualify','api','project','项目/客户 POST /pv/api/erp/project/leads/:id/qualify','POST','/pv/api/erp/project/leads/:id/qualify','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8865,'api:GET /pv/api/erp/project/lead-duplicate-arbitrations','api','project','项目/客户 GET /pv/api/erp/project/lead-duplicate-arbitrations','GET','/pv/api/erp/project/lead-duplicate-arbitrations','[\"store_manager\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8867,'api:POST /pv/api/erp/project/lead-duplicate-arbitrations/:id/close','api','project','项目/客户 POST /pv/api/erp/project/lead-duplicate-arbitrations/:id/close','POST','/pv/api/erp/project/lead-duplicate-arbitrations/:id/close','[\"store_manager\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8869,'api:POST /pv/api/erp/project/lead-duplicate-arbitrations/:id/allow','api','project','项目/客户 POST /pv/api/erp/project/lead-duplicate-arbitrations/:id/allow','POST','/pv/api/erp/project/lead-duplicate-arbitrations/:id/allow','[\"store_manager\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8871,'api:GET /pv/api/erp/project/user-handover/:userId','api','project','项目/客户 GET /pv/api/erp/project/user-handover/:userId','GET','/pv/api/erp/project/user-handover/:userId','[\"store_manager\", \"admin\"]',0,'2026-12-11 04:07:28','2026-12-15 09:58:50'),(8873,'api:POST /pv/api/erp/project/user-handover','api','project','项目/客户 POST /pv/api/erp/project/user-handover','POST','/pv/api/erp/project/user-handover','[\"store_manager\", \"admin\"]',0,'2026-12-11 04:07:28','2026-12-15 09:58:50'),(8875,'api:GET /pv/api/erp/project/prospects','api','project','项目/客户 GET /pv/api/erp/project/prospects','GET','/pv/api/erp/project/prospects','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8877,'api:POST /pv/api/erp/project/prospects','api','project','项目/客户 POST /pv/api/erp/project/prospects','POST','/pv/api/erp/project/prospects','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8879,'api:GET /pv/api/erp/project/prospects/:id','api','project','项目/客户 GET /pv/api/erp/project/prospects/:id','GET','/pv/api/erp/project/prospects/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8881,'api:PATCH /pv/api/erp/project/prospects/:id','api','project','项目/客户 PATCH /pv/api/erp/project/prospects/:id','PATCH','/pv/api/erp/project/prospects/:id','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8883,'api:POST /pv/api/erp/project/prospects/:id/win','api','project','项目/客户 POST /pv/api/erp/project/prospects/:id/win','POST','/pv/api/erp/project/prospects/:id/win','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8885,'api:POST /pv/api/erp/project/prospects/:id/lose','api','project','项目/客户 POST /pv/api/erp/project/prospects/:id/lose','POST','/pv/api/erp/project/prospects/:id/lose','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8887,'api:POST /pv/api/erp/project/prospects/:id/hold','api','project','项目/客户 POST /pv/api/erp/project/prospects/:id/hold','POST','/pv/api/erp/project/prospects/:id/hold','[\"store_manager\", \"store_clerk\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(8979,'api:DELETE /pv/api/erp/sales/orders/:id','api','sales','销售 DELETE /pv/api/erp/sales/orders/:id','DELETE','/pv/api/erp/sales/orders/:id','[\"admin\"]',0,'2026-12-11 04:07:28','2026-12-11 04:07:28'),(10312,'api:GET /pv/api/erp/project/prospect-levels','api','project','项目/客户 GET /pv/api/erp/project/prospect-levels','GET','/pv/api/erp/project/prospect-levels','[\"store_manager\", \"store_clerk\"]',0,'2026-12-13 11:46:05','2026-12-13 11:46:05'),(10315,'api:GET /pv/api/erp/project/prospect-levels/options','api','project','项目/客户 GET /pv/api/erp/project/prospect-levels/options','GET','/pv/api/erp/project/prospect-levels/options','[\"store_manager\", \"store_clerk\"]',0,'2026-12-13 11:46:05','2026-12-13 11:46:05'),(10317,'api:POST /pv/api/erp/project/prospect-levels','api','project','项目/客户 POST /pv/api/erp/project/prospect-levels','POST','/pv/api/erp/project/prospect-levels','[\"admin\"]',0,'2026-12-13 11:46:05','2026-12-13 11:46:05'),(10319,'api:PATCH /pv/api/erp/project/prospect-levels/:id','api','project','项目/客户 PATCH /pv/api/erp/project/prospect-levels/:id','PATCH','/pv/api/erp/project/prospect-levels/:id','[\"admin\"]',0,'2026-12-13 11:46:05','2026-12-13 11:46:05'),(10321,'api:DELETE /pv/api/erp/project/prospect-levels/:id','api','project','项目/客户 DELETE /pv/api/erp/project/prospect-levels/:id','DELETE','/pv/api/erp/project/prospect-levels/:id','[\"admin\"]',0,'2026-12-13 11:46:05','2026-12-13 11:46:05'),(11103,'api:PATCH /pv/api/erp/project/prospects/:id/quiz','api','project','项目/客户 PATCH /pv/api/erp/project/prospects/:id/quiz','PATCH','/pv/api/erp/project/prospects/:id/quiz','[\"store_manager\", \"store_clerk\"]',0,'2026-12-13 15:06:37','2026-12-13 15:06:37'),(11289,'page:commissions','page','sales','提成与成交当量',NULL,NULL,'[\"store_manager\", \"store_clerk\"]',6,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11448,'api:POST /pv/api/erp/project/leads/:id/transfer','api','project','项目/客户 POST /pv/api/erp/project/leads/:id/transfer','POST','/pv/api/erp/project/leads/:id/transfer','[\"store_manager\"]',0,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11459,'api:GET /pv/api/erp/project/commission-rules','api','project','项目/客户 GET /pv/api/erp/project/commission-rules','GET','/pv/api/erp/project/commission-rules','[\"store_manager\", \"store_clerk\"]',0,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11462,'api:PUT /pv/api/erp/project/commission-rules','api','project','项目/客户 PUT /pv/api/erp/project/commission-rules','PUT','/pv/api/erp/project/commission-rules','[\"admin\"]',0,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11465,'api:GET /pv/api/erp/project/commissions','api','project','项目/客户 GET /pv/api/erp/project/commissions','GET','/pv/api/erp/project/commissions','[\"store_manager\", \"store_clerk\"]',0,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11467,'api:POST /pv/api/erp/project/commissions/:id/adjust','api','project','项目/客户 POST /pv/api/erp/project/commissions/:id/adjust','POST','/pv/api/erp/project/commissions/:id/adjust','[\"store_manager\"]',0,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11469,'api:GET /pv/api/erp/project/commissions/:id/adjustments','api','project','项目/客户 GET /pv/api/erp/project/commissions/:id/adjustments','GET','/pv/api/erp/project/commissions/:id/adjustments','[\"store_manager\", \"store_clerk\"]',0,'2026-12-13 20:23:42','2026-12-13 20:23:42'),(11893,'api:POST /pv/api/erp/project/projects/:id/survey-appointment','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/survey-appointment','POST','/pv/api/erp/project/projects/:id/survey-appointment','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11895,'api:POST /pv/api/erp/project/projects/:id/survey-appointment/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/survey-appointment/confirm','POST','/pv/api/erp/project/projects/:id/survey-appointment/confirm','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11897,'api:POST /pv/api/erp/project/projects/:id/survey-appointment/arrive','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/survey-appointment/arrive','POST','/pv/api/erp/project/projects/:id/survey-appointment/arrive','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11903,'api:POST /pv/api/erp/project/projects/:id/solution/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/solution/confirm','POST','/pv/api/erp/project/projects/:id/solution/confirm','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11905,'api:POST /pv/api/erp/project/projects/:id/stages/:stage/open','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/stages/:stage/open','POST','/pv/api/erp/project/projects/:id/stages/:stage/open','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11907,'api:POST /pv/api/erp/project/projects/:id/requirement-sheet','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/requirement-sheet','POST','/pv/api/erp/project/projects/:id/requirement-sheet','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11909,'api:POST /pv/api/erp/project/projects/:id/requirement-sheet/prescreen','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/requirement-sheet/prescreen','POST','/pv/api/erp/project/projects/:id/requirement-sheet/prescreen','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11911,'api:POST /pv/api/erp/project/projects/:id/requirement-sheet/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/requirement-sheet/confirm','POST','/pv/api/erp/project/projects/:id/requirement-sheet/confirm','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11913,'api:POST /pv/api/erp/project/projects/:id/compliance','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/compliance','POST','/pv/api/erp/project/projects/:id/compliance','[\"store_manager\", \"store_clerk\", \"structural_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11925,'api:GET /pv/api/erp/project/projects/:id/electrical-quote','api','project','项目/客户 GET /pv/api/erp/project/projects/:id/electrical-quote','GET','/pv/api/erp/project/projects/:id/electrical-quote','[\"store_manager\", \"store_clerk\", \"electrical_engineer\", \"structural_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11927,'api:PUT /pv/api/erp/project/projects/:id/electrical-quote','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/electrical-quote','PUT','/pv/api/erp/project/projects/:id/electrical-quote','[\"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11929,'api:POST /pv/api/erp/project/projects/:id/electrical-quote/submit','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/electrical-quote/submit','POST','/pv/api/erp/project/projects/:id/electrical-quote/submit','[\"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11931,'api:POST /pv/api/erp/project/projects/:id/electrical-quote/approve','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/electrical-quote/approve','POST','/pv/api/erp/project/projects/:id/electrical-quote/approve','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11933,'api:POST /pv/api/erp/project/projects/:id/electrical-quote/reject','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/electrical-quote/reject','POST','/pv/api/erp/project/projects/:id/electrical-quote/reject','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11941,'api:POST /pv/api/erp/project/projects/:id/contract/customer-confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/contract/customer-confirm','POST','/pv/api/erp/project/projects/:id/contract/customer-confirm','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11943,'api:POST /pv/api/erp/project/projects/:id/contract/stamp','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/contract/stamp','POST','/pv/api/erp/project/projects/:id/contract/stamp','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11945,'api:POST /pv/api/erp/project/projects/:id/payment-plans/:planId/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/payment-plans/:planId/confirm','POST','/pv/api/erp/project/projects/:id/payment-plans/:planId/confirm','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11947,'api:POST /pv/api/erp/project/projects/:id/construction/assign','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/construction/assign','POST','/pv/api/erp/project/projects/:id/construction/assign','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11955,'api:PUT /pv/api/erp/project/projects/:id/construction/preparation','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/construction/preparation','PUT','/pv/api/erp/project/projects/:id/construction/preparation','[\"structural_engineer\", \"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11957,'api:POST /pv/api/erp/project/projects/:id/construction/preparation/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/construction/preparation/confirm','POST','/pv/api/erp/project/projects/:id/construction/preparation/confirm','[\"construction_captain\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11959,'api:POST /pv/api/erp/project/projects/:id/construction/schedule/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/construction/schedule/confirm','POST','/pv/api/erp/project/projects/:id/construction/schedule/confirm','[\"construction_captain\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11961,'api:PUT /pv/api/erp/project/projects/:id/safety-briefing','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/safety-briefing','PUT','/pv/api/erp/project/projects/:id/safety-briefing','[\"store_manager\", \"construction_captain\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11963,'api:POST /pv/api/erp/project/projects/:id/safety-briefing/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/safety-briefing/confirm','POST','/pv/api/erp/project/projects/:id/safety-briefing/confirm','[\"construction_captain\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11965,'api:POST /pv/api/erp/project/projects/:id/change-orders','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/change-orders','POST','/pv/api/erp/project/projects/:id/change-orders','[\"store_manager\", \"structural_engineer\", \"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11967,'api:POST /pv/api/erp/project/projects/:id/change-orders/:changeId/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/change-orders/:changeId/confirm','POST','/pv/api/erp/project/projects/:id/change-orders/:changeId/confirm','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11969,'api:POST /pv/api/erp/project/projects/:id/change-orders/:changeId/reject','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/change-orders/:changeId/reject','POST','/pv/api/erp/project/projects/:id/change-orders/:changeId/reject','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11971,'api:PUT /pv/api/erp/project/projects/:id/assembly','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/assembly','PUT','/pv/api/erp/project/projects/:id/assembly','[\"store_manager\", \"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11973,'api:DELETE /pv/api/erp/project/projects/:id/assembly/:assemblyId','api','project','项目/客户 DELETE /pv/api/erp/project/projects/:id/assembly/:assemblyId','DELETE','/pv/api/erp/project/projects/:id/assembly/:assemblyId','[\"store_manager\", \"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11975,'api:PUT /pv/api/erp/project/projects/:id/commissioning/:type','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/commissioning/:type','PUT','/pv/api/erp/project/projects/:id/commissioning/:type','[\"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11977,'api:POST /pv/api/erp/project/projects/:id/tools','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/tools','POST','/pv/api/erp/project/projects/:id/tools','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11979,'api:POST /pv/api/erp/project/projects/:id/tool-loans','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/tool-loans','POST','/pv/api/erp/project/projects/:id/tool-loans','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11981,'api:POST /pv/api/erp/project/projects/:id/tool-loans/:loanId/deliver','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/tool-loans/:loanId/deliver','POST','/pv/api/erp/project/projects/:id/tool-loans/:loanId/deliver','[\"store_manager\", \"construction_captain\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11983,'api:POST /pv/api/erp/project/projects/:id/tool-loans/:loanId/return','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/tool-loans/:loanId/return','POST','/pv/api/erp/project/projects/:id/tool-loans/:loanId/return','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11985,'api:PUT /pv/api/erp/project/projects/:id/training','api','project','项目/客户 PUT /pv/api/erp/project/projects/:id/training','PUT','/pv/api/erp/project/projects/:id/training','[\"electrical_engineer\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11987,'api:POST /pv/api/erp/project/projects/:id/training/confirm','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/training/confirm','POST','/pv/api/erp/project/projects/:id/training/confirm','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11991,'api:POST /pv/api/erp/project/projects/:id/settle','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/settle','POST','/pv/api/erp/project/projects/:id/settle','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(11993,'api:POST /pv/api/erp/project/projects/:id/followups/:followupId/done','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/followups/:followupId/done','POST','/pv/api/erp/project/projects/:id/followups/:followupId/done','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(12097,'api:POST /pv/api/erp/aftersales/requests/:id/quote','api','aftersales','售后 POST /pv/api/erp/aftersales/requests/:id/quote','POST','/pv/api/erp/aftersales/requests/:id/quote','[\"store_manager\"]',0,'2026-12-15 08:13:01','2026-12-15 08:13:01'),(12815,'api:POST /pv/api/erp/project/projects/:id/cancel','api','project','项目/客户 POST /pv/api/erp/project/projects/:id/cancel','POST','/pv/api/erp/project/projects/:id/cancel','[\"store_manager\", \"store_clerk\"]',0,'2026-12-15 09:05:27','2026-12-15 09:05:27'),(12817,'api:DELETE /pv/api/erp/project/projects/:id','api','project','项目/客户 DELETE /pv/api/erp/project/projects/:id','DELETE','/pv/api/erp/project/projects/:id','[\"admin\"]',0,'2026-12-15 09:05:27','2026-12-15 09:05:27'),(18406,'api:GET /pv/api/erp/project/projects/:id/operation-precheck','api','project','项目/客户 GET /pv/api/erp/project/projects/:id/operation-precheck','GET','/pv/api/erp/project/projects/:id/operation-precheck','[\"store_manager\", \"store_clerk\", \"admin\"]',0,'2026-12-15 16:44:51','2026-12-15 16:44:51');
/*!40000 ALTER TABLE `permissions` ENABLE KEYS */;

--
-- Table structure for table `product_bom_items`
--

DROP TABLE IF EXISTS `product_bom_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_bom_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `parent_product_id` bigint unsigned NOT NULL,
  `component_product_id` bigint unsigned NOT NULL,
  `qty` decimal(14,3) NOT NULL DEFAULT '1.000',
  `unit` varchar(20) DEFAULT NULL,
  `bom_type` varchar(20) NOT NULL DEFAULT 'sales',
  `sort_order` int NOT NULL DEFAULT '0',
  `remark` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bom_parent_component` (`parent_product_id`,`component_product_id`,`bom_type`),
  KEY `idx_bom_component` (`component_product_id`)
) ENGINE=InnoDB AUTO_INCREMENT=27 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `product_bom_items`
--

/*!40000 ALTER TABLE `product_bom_items` DISABLE KEYS */;
INSERT INTO `product_bom_items` VALUES (18,40,36,1.000,NULL,'combination',0,NULL,'2026-12-01 08:56:54','2026-12-01 08:56:54'),(19,40,35,2.000,NULL,'combination',1,NULL,'2026-12-01 08:56:54','2026-12-01 08:56:54'),(20,41,34,1.000,NULL,'combination',0,NULL,'2026-12-01 08:57:33','2026-12-01 08:57:33'),(21,41,35,1.000,NULL,'combination',1,NULL,'2026-12-01 08:57:33','2026-12-01 08:57:33'),(22,43,42,1.000,NULL,'combination',0,NULL,'2026-12-01 09:12:38','2026-12-01 09:12:38'),(23,49,32,1.000,NULL,'sales',0,NULL,'2026-12-02 02:50:30','2026-12-02 02:50:30'),(24,49,29,16.000,NULL,'sales',1,NULL,'2026-12-02 02:50:30','2026-12-02 02:50:30'),(25,49,24,1.000,NULL,'sales',2,NULL,'2026-12-02 02:50:30','2026-12-02 02:50:30'),(26,49,41,1.000,NULL,'sales',3,NULL,'2026-12-02 02:50:30','2026-12-02 02:50:30');
/*!40000 ALTER TABLE `product_bom_items` ENABLE KEYS */;

--
-- Table structure for table `products`
--

DROP TABLE IF EXISTS `products`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `products` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(160) NOT NULL,
  `name_en` varchar(160) DEFAULT NULL,
  `name_km` varchar(160) DEFAULT NULL,
  `category` varchar(40) NOT NULL DEFAULT 'other',
  `product_type` varchar(20) NOT NULL DEFAULT 'material',
  `brand` varchar(80) DEFAULT NULL,
  `model` varchar(120) DEFAULT NULL,
  `spec` varchar(255) DEFAULT NULL,
  `spec_json` json DEFAULT NULL,
  `unit` varchar(20) NOT NULL DEFAULT 'pcs',
  `sale_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `cost_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `supplier_id` bigint unsigned DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_products_code` (`code`),
  KEY `idx_products_category` (`category`),
  KEY `idx_products_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=68 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `products`
--

/*!40000 ALTER TABLE `products` DISABLE KEYS */;
INSERT INTO `products` VALUES (22,'PRD0101','Techfine QD/QA Series Inverter 2012MH','Techfine QD/QA Series Inverter 2012MH','អ៊ីនវើរទ័រ Techfine QD/QA 2012MH','inverter','material','Techfine','2012MH','1.6 kW battery inverter / 2 kW PV inverter / 12 V / single MPPT / pure sine wave','{\"lcd\": \"Displays operating mode / load / input / output\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"Baud rate 2400\", \"phases\": \"Single phase (L+N+PE)\", \"altitude\": \"Altitude ≤1000 m; derating above 1000 m, max 4000 m (IEC62040)\", \"overload\": \"Battery mode: 1 s @105%–150%; 2 s @150%–200%; 400 ms @>200%\", \"parallel\": \"No parallel capability\", \"rated_kw\": 1.6, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"comm_slot\": \"Optional Li-ion BMS communication card, Wi-Fi card, etc.\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 3200, \"transfer_time\": \"10 ms for computer equipment, 20 ms for household appliances\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"12Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(auto-adaptive)\", \"rated_power_pv_w\": 2000, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"100A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%–95% (non-condensing)\", \"pv_max_input_power\": \"3000W\", \"bulk_charge_voltage\": \"14.1Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL mode) / 170-280VAC±3V(UPS mode)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"13.5Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"8.7A\", \"pv_max_charge_current\": \"100A\", \"rated_power_battery_w\": 1600, \"grid_max_charge_current\": \"80A\", \"mppt_best_voltage_range\": \"300-400V\"}','pcs',0.00,0.00,NULL,'inactive','2026-12-01 06:29:09','2026-12-02 03:37:50'),(23,'PRD0102','Techfine QD/QA Series Inverter 3624MH','Techfine QD/QA Series Inverter 3624MH','អ៊ីនវើរទ័រ Techfine QD/QA 3624MH','inverter','material','Techfine','3624MH','3.6 kW battery inverter / 3.6 kW PV inverter / 24 V / single MPPT / pure sine wave','{\"lcd\": \"Displays operating mode / load / input / output\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"Baud rate 2400\", \"phases\": \"Single phase (L+N+PE)\", \"altitude\": \"Altitude ≤1000 m; derating above 1000 m, max 4000 m (IEC62040)\", \"overload\": \"Battery mode: 1 s @105%–150%; 2 s @150%–200%; 400 ms @>200%\", \"parallel\": \"No parallel capability\", \"rated_kw\": 3.6, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"comm_slot\": \"Optional Li-ion BMS communication card, Wi-Fi card, etc.\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 7200, \"transfer_time\": \"10 ms for computer equipment, 20 ms for household appliances\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"24Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(auto-adaptive)\", \"rated_power_pv_w\": 3600, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%–95% (non-condensing)\", \"pv_max_input_power\": \"5000W\", \"bulk_charge_voltage\": \"28.2Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL mode) / 170-280VAC±3V(UPS mode)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"27Vdc\", \"pv_max_input_current\": \"15A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"15.7A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 3600, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"300-400V\"}','pcs',279.54,195.68,NULL,'active','2026-12-01 06:29:09','2026-12-02 03:37:50'),(24,'PRD0103','Techfine QD/QA Series Inverter 6248MH','Techfine QD/QA Series Inverter 6248MH','អ៊ីនវើរទ័រ Techfine QD/QA 6248MH','inverter','material','Techfine','6248MH','6.2 kW battery inverter / 6.2 kW PV inverter / 48 V / single MPPT / pure sine wave','{\"lcd\": \"Displays operating mode / load / input / output\", \"mppt\": 1, \"noise\": \"≤50db\", \"rs232\": \"Baud rate 2400\", \"phases\": \"Single phase (L+N+PE)\", \"altitude\": \"Altitude ≤1000 m; derating above 1000 m, max 4000 m (IEC62040)\", \"overload\": \"Battery mode: 1 s @105%–150%; 2 s @150%–200%; 400 ms @>200%\", \"parallel\": \"No parallel capability\", \"rated_kw\": 6.2, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"comm_slot\": \"Optional Li-ion BMS communication card, Wi-Fi card, etc.\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 12400, \"transfer_time\": \"10 ms for computer equipment, 20 ms for household appliances\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(auto-adaptive)\", \"rated_power_pv_w\": 6200, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"120A\", \"mppt_voltage_range\": \"60-500Vdc\", \"operating_humidity\": \"20%–95% (non-condensing)\", \"pv_max_input_power\": \"8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL mode) / 170-280VAC±3V(UPS mode)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.9A\", \"pv_max_charge_current\": \"120A\", \"rated_power_battery_w\": 6200, \"grid_max_charge_current\": \"100A\", \"mppt_best_voltage_range\": \"360-430V\"}','pcs',403.09,282.16,NULL,'active','2026-12-01 06:29:09','2026-12-02 03:37:50'),(25,'PRD0104','Techfine QD/QA Series Inverter 12048MH','Techfine QD/QA Series Inverter 12048MH','អ៊ីនវើរទ័រ Techfine QD/QA 12048MH','inverter','material','Techfine','12048MH','11 kW battery inverter / 12 kW PV inverter / 48 V / dual MPPT / parallel support','{\"lcd\": \"Displays operating mode / load / input / output\", \"mppt\": 2, \"noise\": \"≤50db\", \"rs232\": \"Baud rate 2400\", \"phases\": \"Single phase (L+N+PE)\", \"altitude\": \"Altitude ≤1000 m; derating above 1000 m, max 4000 m (IEC62040)\", \"overload\": \"Battery mode: 1 s @105%–150%; 2 s @150%–200%; 400 ms @>200%\", \"parallel\": \"Parallel (grid) capability\", \"rated_kw\": 11, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"comm_slot\": \"Optional Li-ion BMS communication card, Wi-Fi card, etc.\", \"output_freq\": \"50/60Hz±0.1%\", \"power_factor\": \">0.99\", \"storage_temp\": \"-15~60°C\", \"certification\": \"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1\", \"peak_power_va\": 24000, \"transfer_time\": \"10 ms for computer equipment, 20 ms for household appliances\", \"max_efficiency\": 98, \"operating_temp\": \"-10~50°C\", \"output_voltage\": \"220/230/240VAC±5%\", \"pv_charge_mode\": \"Dual MPPT\", \"battery_voltage\": \"48Vdc\", \"grid_freq_range\": \"47-53±1Hz/57-62±1Hz\", \"input_freq_range\": \"50Hz/60Hz(auto-adaptive)\", \"rated_power_pv_w\": 12000, \"grid_voltage_range\": \"100-280VAC\", \"max_charge_current\": \"150A\", \"mppt_voltage_range\": \"90-500Vdc\", \"operating_humidity\": \"20%–95% (non-condensing)\", \"pv_max_input_power\": \"2×8500W\", \"bulk_charge_voltage\": \"56.4Vdc\", \"grid_output_voltage\": \"220/230/240VAC±5%\", \"input_voltage_range\": \"90-280VAC±3V(APL mode) / 170-280VAC±3V(UPS mode)\", \"rated_input_voltage\": \"220/230/240VAC\", \"float_charge_voltage\": \"54Vdc\", \"pv_max_input_current\": \"27A/27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"52.2A\", \"pv_max_charge_current\": \"150A\", \"rated_power_battery_w\": 11000, \"grid_max_charge_current\": \"150A\", \"mppt_best_voltage_range\": \"360-430V\"}','pcs',0.00,0.00,NULL,'inactive','2026-12-01 06:29:09','2026-12-02 03:37:50'),(26,'PRD0105','Shinefar SF-M18/G144 Bifacial Module 580W','Shinefar SF-M18/G144 Bifacial Module 580W','ផ្ទាំងសូឡា Shinefar SF-M18/G144 580W','module','material','Shinefar','SF-M18/G144580','580W monocrystalline bifacial, 132 cells / efficiency 22.45% / 2278×1134×30 mm / bifaciality 10%','{\"cable\": \"4.0 mm², 300 mm\", \"cells\": 132, \"frame\": \"Anodized aluminum alloy (custom colors available)\", \"imp_a\": 14.35, \"isc_a\": 15.21, \"vmp_v\": 40.42, \"voc_v\": 48.18, \"packing\": \"37 pcs/pallet, 740 pcs/40HQ\", \"power_w\": 580, \"width_mm\": 1134, \"cell_type\": \"Monocrystalline 182±1.5×99.5±1.5\", \"connector\": \"MC4 compatible\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"Heat-strengthened glass 2.0 mm\", \"efficiency\": 22.45, \"noct_imp_a\": 11.55, \"noct_isc_a\": 12.29, \"noct_vmp_v\": 37.84, \"noct_voc_v\": 45.48, \"bifaciality\": \"10%\", \"front_glass\": \"High-transparency solar glass 2.0 mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 437, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 15.9, \"bifacial_isc_a\": 16.85, \"bifacial_vmp_v\": 40.42, \"bifacial_voc_v\": 48.18, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 643, \"max_system_voltage\": \"1500V DC\"}','pcs',0.00,0.00,3,'inactive','2026-12-01 06:37:15','2026-12-02 03:37:50'),(27,'PRD0106','Shinefar SF-M18/G144 Bifacial Module 585W','Shinefar SF-M18/G144 Bifacial Module 585W','ផ្ទាំងសូឡា Shinefar SF-M18/G144 585W','module','material','Shinefar','SF-M18/G144585','585W monocrystalline bifacial, 132 cells / efficiency 22.65% / 2278×1134×30 mm / bifaciality 10%','{\"cable\": \"4.0 mm², 300 mm\", \"cells\": 132, \"frame\": \"Anodized aluminum alloy (custom colors available)\", \"imp_a\": 14.4, \"isc_a\": 15.26, \"vmp_v\": 40.63, \"voc_v\": 48.38, \"packing\": \"37 pcs/pallet, 740 pcs/40HQ\", \"power_w\": 585, \"width_mm\": 1134, \"cell_type\": \"Monocrystalline 182±1.5×99.5±1.5\", \"connector\": \"MC4 compatible\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"Heat-strengthened glass 2.0 mm\", \"efficiency\": 22.65, \"noct_imp_a\": 11.59, \"noct_isc_a\": 12.33, \"noct_vmp_v\": 38.03, \"noct_voc_v\": 45.67, \"bifaciality\": \"10%\", \"front_glass\": \"High-transparency solar glass 2.0 mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 441, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 15.96, \"bifacial_isc_a\": 16.91, \"bifacial_vmp_v\": 40.63, \"bifacial_voc_v\": 48.38, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 648, \"max_system_voltage\": \"1500V DC\"}','pcs',0.00,0.00,3,'inactive','2026-12-01 06:37:15','2026-12-02 03:37:50'),(28,'PRD0107','Shinefar SF-M18/G144 Bifacial Module 595W','Shinefar SF-M18/G144 Bifacial Module 595W','ផ្ទាំងសូឡា Shinefar SF-M18/G144 595W','module','material','Shinefar','SF-M18/G144595','595W monocrystalline bifacial, 132 cells / efficiency 23.03% / 2278×1134×30 mm / bifaciality 10%','{\"cable\": \"4.0 mm², 300 mm\", \"cells\": 132, \"frame\": \"Anodized aluminum alloy (custom colors available)\", \"imp_a\": 14.5, \"isc_a\": 15.4, \"vmp_v\": 41.03, \"voc_v\": 48.78, \"packing\": \"37 pcs/pallet, 740 pcs/40HQ\", \"power_w\": 595, \"width_mm\": 1134, \"cell_type\": \"Monocrystalline 182±1.5×99.5±1.5\", \"connector\": \"MC4 compatible\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"Heat-strengthened glass 2.0 mm\", \"efficiency\": 23.03, \"noct_imp_a\": 11.67, \"noct_isc_a\": 12.44, \"noct_vmp_v\": 38.41, \"noct_voc_v\": 46.04, \"bifaciality\": \"10%\", \"front_glass\": \"High-transparency solar glass 2.0 mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 448, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.07, \"bifacial_isc_a\": 17.06, \"bifacial_vmp_v\": 41.03, \"bifacial_voc_v\": 48.78, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 659, \"max_system_voltage\": \"1500V DC\"}','pcs',0.00,0.00,3,'inactive','2026-12-01 06:37:15','2026-12-02 03:37:50'),(29,'PRD0108','Shinefar SF-M18/G144 Bifacial Module 600W','Shinefar SF-M18/G144 Bifacial Module 600W','ផ្ទាំងសូឡា Shinefar SF-M18/G144 600W','module','material','Shinefar','SF-M18/G144600','600W monocrystalline bifacial, 132 cells / efficiency 23.23% / 2278×1134×30 mm / bifaciality 10%','{\"cable\": \"4.0 mm², 300 mm\", \"cells\": 132, \"frame\": \"Anodized aluminum alloy (custom colors available)\", \"imp_a\": 14.55, \"isc_a\": 15.47, \"vmp_v\": 41.23, \"voc_v\": 48.98, \"packing\": \"37 pcs/pallet, 740 pcs/40HQ\", \"power_w\": 600, \"width_mm\": 1134, \"cell_type\": \"Monocrystalline 182±1.5×99.5±1.5\", \"connector\": \"MC4 compatible\", \"height_mm\": 2278, \"weight_kg\": 31.5, \"back_glass\": \"Heat-strengthened glass 2.0 mm\", \"efficiency\": 23.23, \"noct_imp_a\": 11.71, \"noct_isc_a\": 12.5, \"noct_vmp_v\": 38.6, \"noct_voc_v\": 46.23, \"bifaciality\": \"10%\", \"front_glass\": \"High-transparency solar glass 2.0 mm\", \"junction_box\": \"IP68\", \"noct_power_w\": 452, \"thickness_mm\": 30, \"bypass_diodes\": 3, \"bifacial_imp_a\": 16.12, \"bifacial_isc_a\": 17.14, \"bifacial_vmp_v\": 41.23, \"bifacial_voc_v\": 48.98, \"operating_temp\": \"-40~+85°C\", \"wind_snow_load\": \"2400Pa/5400Pa\", \"max_series_fuse\": \"25A\", \"bifacial_power_w\": 665, \"max_system_voltage\": \"1500V DC\"}','pcs',114.29,80.00,3,'active','2026-12-01 06:37:15','2026-12-02 03:37:50'),(30,'PRD0109','PV Bracket - Beam','PV Bracket - Beam','PV Bracket - Beam','bracket','material','Chenxiang','C','42*42*2.5','{\"material\": \"SG350-ZM270\", \"thickness_mm\": 2.5}','m',3.37,2.36,NULL,'active','2026-12-01 07:47:07','2026-12-02 03:37:50'),(32,'PRD0110','Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh','Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh','ថ្មផ្ទុកថាមពល Felicity FLA48350TG2 17.5kWh','battery','material','Felicity','FLA48350TG2','17.5 kWh LiFePO4 / 51.2 V / 175 A / 8000 cycles / IP21','{\"dod\": \"≥95%\", \"cycles\": 8000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"Built-in smart BMS, breaker, fuse\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8750, \"scalability\": \"Up to 15 units in parallel (262.5 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 17.5, \"installation\": \"Floor-mounted\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 175, \"net_weight_kg\": 122.5, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 300, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 144.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"960×555×450mm\", \"cycle_test_condition\": \"≥8000 cycles (25°C±2°C, 0.5C/0.5C, 90% DOD, 70% EOL)\"}','pcs',1971.43,1380.00,4,'active','2026-12-01 08:19:00','2026-12-15 11:37:07'),(33,'PRD0111','PV Bracket - Post','PV Bracket - Post','Bracket - Post','bracket','material','Chenxiang','C','42*52*3.0','{\"material\": \"SG350-ZM270\", \"thickness_mm\": 3}','m',5.57,3.90,NULL,'active','2026-12-01 08:23:51','2026-12-02 03:37:50'),(34,'PRD0112','PV Combination Box 2-1','PV Combination Box 2-1','PV Combination Box 2-1','other','material','SOLARHUB',NULL,'2 in 1 out','{\"ip\": \"ip65\"}','pcs',64.29,45.00,NULL,'active','2026-12-01 08:33:32','2026-12-02 02:57:45'),(35,'PRD0113','PV Anti-loop Box 2-2','PV Anti-loop Box','PV Anti-loop Box','other','material','SOLARHUB',NULL,NULL,'{}','pcs',64.29,45.00,NULL,'active','2026-12-01 08:34:19','2026-12-02 02:57:45'),(36,'PRD0114','PV Combination Box 4-2','PV Combination Box 4-2','PV Combination Box 4-2','other','material','SOLARHUB',NULL,NULL,'{}','pcs',107.14,75.00,NULL,'active','2026-12-01 08:35:44','2026-12-02 02:57:45'),(37,'PRD0115','PVF-1 Cable 6mm','PVF-1 Cable 6mm','PVF-1 Cable 6mm','cable','material',NULL,NULL,NULL,'{}','m',1.86,1.30,NULL,'active','2026-12-01 08:38:42','2026-12-02 02:57:45'),(38,'PRD0116','PVF-1 Cable 4mm','PVF-1 Cable 4mm','PVF-1 Cable 4mm','cable','material',NULL,NULL,NULL,'{}','m',1.43,1.00,NULL,'active','2026-12-01 08:39:13','2026-12-02 02:57:45'),(40,'PRD0118','DC Accessories 4 Strings','DC Accessories 4 Strings','DC Accessories 4 Strings','combination','combination',NULL,NULL,NULL,NULL,'set',235.71,165.00,NULL,'active','2026-12-01 08:56:54','2026-12-02 02:57:45'),(41,'PRD0119','DC Accessories 2 Strings','DC Accessories 2 Strings','DC Accessories 2 Strings','combination','combination',NULL,NULL,NULL,NULL,'set',128.57,90.00,NULL,'active','2026-12-01 08:57:32','2026-12-02 02:57:45'),(42,'PRD0120','PV Combination Box 1-1','PV Combination Box 1-1','PV Combination Box 1-1','other','material','SOLARHUB',NULL,NULL,'{}','pcs',42.86,30.00,NULL,'active','2026-12-01 09:08:25','2026-12-02 03:37:50'),(43,'PRD0121','DC Accessories 1 String','DC Accessories 1 String','DC Accessories 1 String','combination','combination',NULL,NULL,NULL,NULL,'set',42.86,30.00,NULL,'active','2026-12-01 09:12:38','2026-12-02 02:57:45'),(44,'PRD0122','Felicity FLA48300TG2 LiFePO4 Battery 15kWh','Felicity FLA48300TG2 LiFePO4 Battery 15kWh','ថ្មផ្ទុកថាមពល Felicity FLA48300TG2 15kWh','battery','material','Felicity','FLA48300TG2','15 kWh LiFePO4 / 51.2 V / 160 A / 6000 cycles / IP21','{\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"435×880×247mm\", \"protection\": \"Built-in smart BMS, breaker, fuse\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 8000, \"scalability\": \"Up to 15 units in parallel (225 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 15, \"installation\": \"Floor-mounted\", \"peak_power_w\": 11500, \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 160, \"net_weight_kg\": 118.5, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 230, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 140.5, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"960×555×450mm\", \"cycle_test_condition\": \"≥6000 cycles (25°C±2°C, 0.5C/0.5C, 90% DOD, 70% EOL)\", \"recommended_current_a\": 80}','pcs',1821.43,1275.00,4,'active','2026-12-01 10:27:20','2026-12-15 11:37:07'),(45,'PRD0123','Felicity FLA48100 LiFePO4 Battery 5.12kWh','Felicity FLA48100 LiFePO4 Battery 5.12kWh','ថ្មផ្ទុកថាមពល Felicity FLA48100 5.12kWh','battery','material','Felicity','FLA48100','5.12 kWh LiFePO4 / 51.2 V / 150 A / 6000 cycles / IP21','{\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"663×400×178mm\", \"protection\": \"Built-in smart BMS, breaker, fuse\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 7500, \"scalability\": \"Up to 15 units in parallel (76.8 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 5.12, \"installation\": \"Wall-mounted / floor-mounted\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 150, \"net_weight_kg\": 48, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 150, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 55, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"782×522×262mm\", \"recommended_power_w\": 5000, \"recommended_current_a\": 100}','pcs',828.57,580.00,4,'active','2026-12-01 10:27:20','2026-12-15 11:37:07'),(46,'PRD0124','Felicity FLA24200WG2 LiFePO4 Battery 5kWh','Felicity FLA24200WG2 LiFePO4 Battery 5kWh','ថ្មផ្ទុកថាមពល Felicity FLA24200WG2 5kWh','battery','material','Felicity','FLA24200WG2','5 kWh LiFePO4 / 25.6 V / 150 A / 6000 cycles / IP21','{\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 25.6, \"dimensions\": \"445×433×194mm\", \"protection\": \"Built-in smart BMS, fuse\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 3840, \"scalability\": \"Up to 15 units in parallel (75 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 5, \"installation\": \"Wall-mounted / floor-mounted\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"28.8V\", \"max_current_a\": 150, \"net_weight_kg\": 37, \"charge_voltage\": \"28.8V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 200, \"warranty_years\": 7, \"cut_off_voltage\": \"24V\", \"gross_weight_kg\": 42, \"protection_level\": \"IP21\", \"operating_voltage\": \"22.4-28.8V\", \"package_dimension\": \"555×547×262mm\"}','pcs',714.29,500.00,4,'inactive','2026-12-01 10:27:20','2026-12-15 11:37:07'),(47,'PRD0125','Felicity FLA12100 LiFePO4 Battery 1.28kWh','Felicity FLA12100 LiFePO4 Battery 1.28kWh','ថ្មផ្ទុកថាមពល Felicity FLA12100 1.28kWh','battery','material','Felicity','FLA12100','1.28 kWh LiFePO4 / 12.8 V / 150 A / 6000 cycles / IP21','{\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LED\", \"voltage\": 12.8, \"dimensions\": \"295×201×199mm\", \"protection\": \"Built-in smart BMS, fuse\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 1875, \"scalability\": \"Up to 16 units in parallel (20.48 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 1.28, \"installation\": \"Floor-standing installation\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"14.4V\", \"max_current_a\": 150, \"net_weight_kg\": 10, \"charge_voltage\": \"14.4V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 150, \"warranty_years\": 5, \"cut_off_voltage\": \"12V\", \"gross_weight_kg\": 12, \"protection_level\": \"IP21\", \"operating_voltage\": \"11.2-14.4V\", \"package_dimension\": \"357×263×261mm\"}','pcs',0.00,0.00,4,'inactive','2026-12-01 10:27:20','2026-12-02 03:37:50'),(48,'PRD0126','Felicity FLH48100UG2 Stackable High-Voltage Battery (5.12kWh/module)','Felicity FLH48100UG2 Stackable High-Voltage Battery (5.12kWh/module)','ប្រព័ន្ធថ្មវ៉ុលខ្ពស់ Felicity FLH48100UG2 (5.12kWh/ម៉ូឌុល)','battery','material','Felicity','FLH48100UG2','51.2 V/100 Ah module, 5–16 modules stacked (25.6–81.92 kWh) / 6000 cycles / IP20','{\"dod\": \"90%\", \"cycles\": 6000, \"display\": \"LED+LCD\", \"voltage\": 51.2, \"altitude\": \"≤3000 m\", \"humidity\": \"5%–95%\", \"variants\": {\"rack_9_tier\": {\"model\": \"FLH48100R9G2\", \"weight_kg\": 37.7, \"dimensions\": \"590×532×1515.5mm (9 tiers)\", \"package_dimension\": \"657×138×1595mm\", \"package_weight_kg\": 43.2}, \"rack_13_tier\": {\"model\": \"FLH48100R13G2\", \"weight_kg\": 49, \"dimensions\": \"590×532×2087.5mm (13 tiers)\", \"package_dimension\": \"657×138×2167mm\", \"package_weight_kg\": 57}, \"battery_module\": {\"model\": \"FLH48100UMG2\", \"weight_kg\": 41.3, \"dimensions\": \"482.6×565×133mm\", \"package_dimension\": \"687×562×250mm\", \"package_weight_kg\": 45}}, \"dimensions\": \"482.6×565×150mm（control module）\", \"protection\": \"Built-in smart BMS, breaker, fuse\", \"capacity_ah\": 100, \"charge_temp\": \"0~55°C\", \"scalability\": \"5–16 modules stacked (25.6–81.92 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 5.12, \"installation\": \"Rack-mounted\", \"storage_temp\": \"0~35°C\", \"certification\": \"CE / IEC62619 / UN38.3\", \"communication\": \"RS485 / CAN\", \"max_bmu_count\": 16, \"max_current_a\": 100, \"discharge_temp\": \"-20~55°C\", \"module_options\": [{\"modules\": 5, \"system_voltage\": \"256V\", \"operating_voltage\": \"232-288V\", \"rated_dc_power_kw\": 25.6, \"system_energy_kwh\": 25.6, \"usable_energy_kwh\": 23.04}, {\"modules\": 8, \"system_voltage\": \"409.6V\", \"operating_voltage\": \"371.2-460.8V\", \"rated_dc_power_kw\": 40.96, \"system_energy_kwh\": 40.96, \"usable_energy_kwh\": 36.86}, {\"modules\": 12, \"system_voltage\": \"614.4V\", \"operating_voltage\": \"556.8-691.2V\", \"rated_dc_power_kw\": 61.44, \"system_energy_kwh\": 61.44, \"usable_energy_kwh\": 55.3}, {\"modules\": 16, \"system_voltage\": \"819.2V\", \"operating_voltage\": \"742.4-921.6V\", \"rated_dc_power_kw\": 81.92, \"system_energy_kwh\": 81.92, \"usable_energy_kwh\": 73.73}], \"warranty_years\": 10, \"protection_level\": \"IP20\", \"package_dimension\": \"687×562×269mm（control module）\", \"battery_designation\": \"IFpP54/150/120[(1P16S)NS]M/-20+50/90\", \"cycle_test_condition\": \"0.5C charging/discharging @25±2°C, EOL 70%\", \"recommended_current_a\": 50, \"control_module_weight_kg\": 10.3, \"control_module_package_weight_kg\": 16.7}','pcs',0.00,0.00,4,'active','2026-12-01 10:27:20','2026-12-07 07:16:41'),(49,'PRD0127','6.2kW Ultra','6.2kW Ultra','6.2kW Ultra','package','package',NULL,NULL,NULL,NULL,'set',4645.94,3252.16,NULL,'active','2026-12-02 02:50:28','2026-12-02 02:57:45'),(51,'PRD0128','Felicity IVAM6048P1G1 Off-Grid Inverter 6kW','Felicity IVAM6048P1G1 Off-Grid Inverter 6kW',NULL,'inverter','material','Felicity','IVAM6048P1G1','6 kW off-grid inverter / 48 V / dual MPPT / 9600 W PV input / IP65','{\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"Performance mode <50 dB; low-noise mode <46 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 12 units\", \"rated_kw\": 6, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"435×320×183 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 1+1\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 13.3, \"peak_power_va\": 12000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 1, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 9600, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"572×462×310 mm\", \"grid_input_current\": \"35A\", \"max_charge_current\": \"135A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"9600W\", \"max_pv_access_power\": \"12000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"20A+20A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"26.1A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"135A\", \"rated_power_battery_w\": 6000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"35A\", \"mppt_best_voltage_range\": \"300-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"27A+27A\", \"max_battery_charge_input_power\": \"6000W\"}','pcs',542.86,380.00,4,'active','2026-12-07 07:08:29','2026-12-15 11:37:07'),(52,'PRD0129','Felicity IVAM8048P1G1 Off-Grid Inverter 8kW','Felicity IVAM8048P1G1 Off-Grid Inverter 8kW',NULL,'inverter','material','Felicity','IVAM8048P1G1','8 kW off-grid inverter / 48 V / dual MPPT / 12800 W PV input / IP65','{\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"Performance mode <50 dB; low-noise mode <46 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 12 units\", \"rated_kw\": 8, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"456.5×363×183.2 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 2+2\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 14.5, \"peak_power_va\": 16000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 1, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"gross_weight_kg\": 17.5, \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 12800, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"552×447×270 mm\", \"grid_input_current\": \"50A\", \"max_charge_current\": \"190A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"12800W\", \"max_pv_access_power\": \"16000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"27A+27A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"34.8A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"190A\", \"rated_power_battery_w\": 8000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"50A\", \"mppt_best_voltage_range\": \"200-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"40A+40A\", \"max_battery_charge_input_power\": \"8000W\"}','pcs',757.14,530.00,4,'active','2026-12-07 07:08:30','2026-12-15 11:37:07'),(53,'PRD0130','Felicity IVAM12048P1G1 Off-Grid Inverter 12kW','Felicity IVAM12048P1G1 Off-Grid Inverter 12kW',NULL,'inverter','material','Felicity','IVAM12048P1G1','12 kW off-grid inverter / 48 V / dual MPPT / 19200 W PV input / IP65','{\"afci\": \"Optional\", \"mppt\": 2, \"thdi\": \"<3%\", \"noise\": \"<55 dB\", \"phases\": \"Single phase\", \"cooling\": \"Intelligent air cooling\", \"display\": \"LCD+LED\", \"monitor\": \"Wi-Fi/LAN (optional)\", \"altitude\": \"3000 m\", \"parallel\": \"Up to 6 units\", \"rated_kw\": 12, \"topology\": \"L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"594×385×203 mm\", \"output_freq\": \"50Hz/60Hz\", \"battery_type\": \"Lead-acid or Lithium-Ion\", \"mppt_strings\": \"2 / 2+2\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 21.4, \"peak_power_va\": 24000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 2, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"230VAC\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 5, \"battery_voltage\": \"48Vdc\", \"euro_efficiency\": 96.5, \"grid_freq_range\": \"40-65Hz\", \"gross_weight_kg\": 25.4, \"mppt_efficiency\": \">99%\", \"input_freq_range\": \"40-65Hz\", \"rated_power_pv_w\": 19200, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"inverter_topology\": \"Non-isolated\", \"package_dimension\": \"752×507×348 mm\", \"grid_input_current\": \"60A\", \"max_charge_current\": \"250A\", \"mppt_voltage_range\": \"90-425Vdc\", \"operating_humidity\": \"0-100%\", \"pv_max_input_power\": \"19200W\", \"input_voltage_range\": \"90-264VAC (APL default) / 170-264VAC (UPS)\", \"max_pv_access_power\": \"24000W\", \"pv_start_up_voltage\": \"90V\", \"rated_input_voltage\": \"230VAC\", \"max_backfeed_current\": \"0A\", \"overvoltage_category\": \"Category II (DC), Category III (AC)\", \"pv_max_input_current\": \"32A+32A\", \"pv_max_input_voltage\": \"500Vdc\", \"rated_output_current\": \"52.2A\", \"battery_voltage_range\": \"40-60Vdc\", \"max_discharge_current\": \"250A\", \"rated_power_battery_w\": 12000, \"rated_pv_input_voltage\": \"370V\", \"generator_input_current\": \"60A\", \"mppt_best_voltage_range\": \"200-425Vdc\", \"li_ion_charging_strategy\": \"Self-adaptation to BMS\", \"pv_max_short_circuit_current\": \"48A+48A\", \"max_battery_charge_input_power\": \"12000W\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:30','2026-12-15 11:37:07'),(54,'PRD0131','Felicity FLA48200 LiFePO4 Battery 10kWh','Felicity FLA48200 LiFePO4 Battery 10kWh',NULL,'battery','material','Felicity','FLA48200','10 kWh LiFePO4 / 51.2 V / 150 A / 6000 cycles / IP21','{\"dod\": \"≥95%\", \"cycles\": 6000, \"display\": \"LCD+LED\", \"voltage\": 51.2, \"dimensions\": \"735×433×188mm\", \"protection\": \"Built-in smart BMS, breaker, fuse\", \"charge_temp\": \"0~55°C\", \"max_power_w\": 7500, \"scalability\": \"Up to 15 units in parallel (150 kWh)\", \"battery_type\": \"LiFePO4\", \"capacity_kwh\": 10, \"installation\": \"Wall-mounted / floor-mounted\", \"communication\": \"RS485 / CAN\", \"float_voltage\": \"57.6V\", \"max_current_a\": 150, \"net_weight_kg\": 68, \"charge_voltage\": \"57.6V\", \"discharge_temp\": \"-20~55°C\", \"peak_current_a\": 150, \"warranty_years\": 7, \"cut_off_voltage\": \"48V\", \"gross_weight_kg\": 88, \"protection_level\": \"IP21\", \"operating_voltage\": \"44.8-57.6V\", \"package_dimension\": \"849×550×362mm\", \"recommended_power_w\": 6000, \"recommended_current_a\": 120}','pcs',1400.00,980.00,4,'active','2026-12-07 07:08:31','2026-12-15 11:37:07'),(55,'PRD0132','Felicity IVGM50KHP3G2 Three-Phase Hybrid Inverter 50kW','Felicity IVGM50KHP3G2 Three-Phase Hybrid Inverter 50kW',NULL,'inverter','material','Felicity','IVGM50KHP3G2','50 kW three-phase hybrid inverter / 160-800 Vdc battery / 4 MPPT / 100 kW PV access / IP65','{\"mppt\": 4, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"monitor\": \"WiFi/GPRS\", \"altitude\": \"3000 m (>2000 m derating)\", \"rated_kw\": 50, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"940×582×340 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"installation\": \"Wall-mounted\", \"mppt_strings\": \"2 strings per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 87.1, \"peak_power_va\": 75000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 2, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>50°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 10, \"battery_voltage\": \"160-800Vdc\", \"euro_efficiency\": 97, \"grid_regulation\": \"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129\", \"gross_weight_kg\": 107.1, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 80000, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"package_dimension\": \"1114×774×469 mm\", \"max_charge_current\": \"50A+50A\", \"max_output_current\": \"79.7A\", \"mppt_voltage_range\": \"150-850Vdc\", \"operating_humidity\": \"0-95% (non-condensing)\", \"pv_max_input_power\": \"80kW\", \"max_pv_access_power\": \"100kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"36A+36A+36A\", \"pv_max_input_voltage\": \"1000Vdc\", \"pv_min_input_voltage\": \"150Vdc\", \"rated_output_current\": \"72.5A\", \"max_discharge_current\": \"50A+50A\", \"rated_power_battery_w\": 50000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"555-850Vdc\", \"max_ac_input_output_power\": \"55kW\", \"max_ac_passthrough_current\": \"200A\", \"pv_max_short_circuit_current\": \"55A+55A+55A\", \"max_output_overcurrent_protection\": \"192A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:33','2026-12-15 11:37:07'),(56,'PRD0133','Felicity IVGM40KHP3G2 Three-Phase Hybrid Inverter 40kW','Felicity IVGM40KHP3G2 Three-Phase Hybrid Inverter 40kW',NULL,'inverter','material','Felicity','IVGM40KHP3G2','40 kW three-phase hybrid inverter / 160-800 Vdc battery / 3 MPPT / 80 kW PV access / IP65','{\"mppt\": 3, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"monitor\": \"WiFi/GPRS\", \"altitude\": \"3000 m (>2000 m derating)\", \"rated_kw\": 40, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"940×582×340 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"installation\": \"Wall-mounted\", \"mppt_strings\": \"2 strings per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 87.1, \"peak_power_va\": 60000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 2, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>50°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 10, \"battery_voltage\": \"160-800Vdc\", \"euro_efficiency\": 97, \"grid_regulation\": \"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129\", \"gross_weight_kg\": 107.1, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 64000, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"package_dimension\": \"1114×774×469 mm\", \"max_charge_current\": \"50A+50A\", \"max_output_current\": \"63.8A\", \"mppt_voltage_range\": \"150-850Vdc\", \"operating_humidity\": \"0-95% (non-condensing)\", \"pv_max_input_power\": \"64kW\", \"max_pv_access_power\": \"80kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"36A+36A+36A\", \"pv_max_input_voltage\": \"1000Vdc\", \"pv_min_input_voltage\": \"150Vdc\", \"rated_output_current\": \"58A\", \"max_discharge_current\": \"50A+50A\", \"rated_power_battery_w\": 40000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"444-850Vdc\", \"max_ac_input_output_power\": \"44kW\", \"max_ac_passthrough_current\": \"200A\", \"pv_max_short_circuit_current\": \"55A+55A+55A\", \"max_output_overcurrent_protection\": \"144A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:33','2026-12-15 11:37:07'),(57,'PRD0134','Felicity IVGM30KHP3G2 Three-Phase Hybrid Inverter 30kW','Felicity IVGM30KHP3G2 Three-Phase Hybrid Inverter 30kW',NULL,'inverter','material','Felicity','IVGM30KHP3G2','30 kW three-phase hybrid inverter / 160-800 Vdc battery / 3 MPPT / 60 kW PV access / IP65','{\"mppt\": 3, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"monitor\": \"WiFi/GPRS\", \"altitude\": \"3000 m (>2000 m derating)\", \"rated_kw\": 30, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"940×582×340 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"installation\": \"Wall-mounted\", \"mppt_strings\": \"2 strings per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 87.1, \"peak_power_va\": 45000, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 2, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>50°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 10, \"battery_voltage\": \"160-800Vdc\", \"euro_efficiency\": 97, \"grid_regulation\": \"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129\", \"gross_weight_kg\": 107.1, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 48000, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"package_dimension\": \"1114×774×469 mm\", \"max_charge_current\": \"50A+50A\", \"max_output_current\": \"47.9A\", \"mppt_voltage_range\": \"150-850Vdc\", \"operating_humidity\": \"0-95% (non-condensing)\", \"pv_max_input_power\": \"48kW\", \"max_pv_access_power\": \"60kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"36A+36A\", \"pv_max_input_voltage\": \"1000Vdc\", \"pv_min_input_voltage\": \"150Vdc\", \"rated_output_current\": \"43.5A\", \"max_discharge_current\": \"50A+50A\", \"rated_power_battery_w\": 30000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"444-850Vdc\", \"max_ac_input_output_power\": \"33kW\", \"max_ac_passthrough_current\": \"200A\", \"pv_max_short_circuit_current\": \"55A+55A\", \"max_output_overcurrent_protection\": \"144A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:33','2026-12-15 11:37:07'),(58,'PRD0135','Felicity IVGM29KHP3G2 Three-Phase Hybrid Inverter 29.9kW','Felicity IVGM29KHP3G2 Three-Phase Hybrid Inverter 29.9kW',NULL,'inverter','material','Felicity','IVGM29KHP3G2','29.9 kW three-phase hybrid inverter / 160-800 Vdc battery / 2 MPPT / 59.8 kW PV access / IP65','{\"mppt\": 2, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"monitor\": \"WiFi/GPRS\", \"altitude\": \"3000 m (>2000 m derating)\", \"rated_kw\": 29.9, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"940×582×340 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"installation\": \"Wall-mounted\", \"mppt_strings\": \"2 strings per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 87.1, \"peak_power_va\": 44850, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 2, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>50°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 10, \"battery_voltage\": \"160-800Vdc\", \"euro_efficiency\": 97, \"grid_regulation\": \"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129\", \"gross_weight_kg\": 107.1, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 47840, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"package_dimension\": \"1114×774×469 mm\", \"max_charge_current\": \"50A+50A\", \"max_output_current\": \"43.4A\", \"mppt_voltage_range\": \"150-850Vdc\", \"operating_humidity\": \"0-95% (non-condensing)\", \"pv_max_input_power\": \"47.84kW\", \"max_pv_access_power\": \"59.8kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"36A+36A\", \"pv_max_input_voltage\": \"1000Vdc\", \"pv_min_input_voltage\": \"150Vdc\", \"rated_output_current\": \"43.4A\", \"max_discharge_current\": \"50A+50A\", \"rated_power_battery_w\": 29900, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"443-850Vdc\", \"max_ac_input_output_power\": \"29.9kW\", \"max_ac_passthrough_current\": \"200A\", \"pv_max_short_circuit_current\": \"55A+55A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:33','2026-12-15 11:37:07'),(59,'PRD0136','Felicity IVGM25KHP3G2 Three-Phase Hybrid Inverter 25kW','Felicity IVGM25KHP3G2 Three-Phase Hybrid Inverter 25kW',NULL,'inverter','material','Felicity','IVGM25KHP3G2','25 kW three-phase hybrid inverter / 160-800 Vdc battery / 2 MPPT / 50 kW PV access / IP65','{\"mppt\": 2, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"monitor\": \"WiFi/GPRS\", \"altitude\": \"3000 m (>2000 m derating)\", \"rated_kw\": 25, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP65\", \"dimensions\": \"940×582×340 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, insulation monitoring, residual current, output overcurrent/short circuit/overvoltage, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"installation\": \"Wall-mounted\", \"mppt_strings\": \"2 strings per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"communication\": \"RS485, CAN\", \"net_weight_kg\": 87.1, \"peak_power_va\": 37500, \"transfer_time\": \"10 ms (UPS) / 20 ms (APL)\", \"battery_inputs\": 2, \"max_efficiency\": 97.6, \"operating_temp\": \"-40~+60°C (>50°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"warranty_years\": 10, \"battery_voltage\": \"160-800Vdc\", \"euro_efficiency\": 97, \"grid_regulation\": \"NRS 097-2-1, VDE4105, EN50549-1, AS 4777.2, GB/T 34120, GB/T 34133, GB/T 34129\", \"gross_weight_kg\": 107.1, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 40000, \"surge_protection\": \"Type II (DC), Type II (AC)\", \"package_dimension\": \"1114×774×469 mm\", \"max_charge_current\": \"50A+50A\", \"max_output_current\": \"39.9A\", \"mppt_voltage_range\": \"150-850Vdc\", \"operating_humidity\": \"0-95% (non-condensing)\", \"pv_max_input_power\": \"40kW\", \"max_pv_access_power\": \"50kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"36A+36A\", \"pv_max_input_voltage\": \"1000Vdc\", \"pv_min_input_voltage\": \"150Vdc\", \"rated_output_current\": \"36.3A\", \"max_discharge_current\": \"50A+50A\", \"rated_power_battery_w\": 25000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"555-850Vdc\", \"max_ac_input_output_power\": \"27.5kW\", \"max_ac_passthrough_current\": \"200A\", \"pv_max_short_circuit_current\": \"55A+55A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:33','2026-12-15 11:37:07'),(60,'PRD0137','Felicity IVGM75KHP3G1 Three-Phase Hybrid Inverter 75kW','Felicity IVGM75KHP3G1 Three-Phase Hybrid Inverter 75kW',NULL,'inverter','material','Felicity','IVGM75KHP3G1','75 kW three-phase hybrid inverter / 160-950 Vdc battery / 8 MPPT / 150 kW DC input / IP66','{\"mppt\": 8, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"altitude\": \"4000 m\", \"rated_kw\": 75, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP66\", \"dimensions\": \"1250×796×364 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"mppt_strings\": \"1 string per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"net_weight_kg\": 151.6, \"battery_inputs\": 2, \"max_efficiency\": 98.8, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"160-950Vdc\", \"euro_efficiency\": 98.2, \"grid_regulation\": \"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110\", \"gross_weight_kg\": 208.5, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 150000, \"surge_protection\": \"Type II (DC), Type III (AC)\", \"package_dimension\": \"1410×970×652 mm\", \"max_charge_current\": \"120A+120A\", \"max_output_current\": \"119.6A\", \"mppt_voltage_range\": \"150-950Vdc\", \"operating_humidity\": \"0-100% (non-condensing)\", \"pv_max_input_power\": \"150kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"8×45A\", \"pv_max_input_voltage\": \"1000Vdc\", \"rated_output_current\": \"108.7A\", \"max_discharge_current\": \"120A+120A\", \"rated_power_battery_w\": 75000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"416-950Vdc\", \"max_ac_input_output_power\": \"82.5kVA\", \"max_ac_passthrough_current\": \"270A\", \"pv_max_short_circuit_current\": \"8×68A\", \"pv_max_input_power_per_tracker\": \"18.75kW\", \"max_output_overcurrent_protection\": \"218A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:34','2026-12-15 11:37:07'),(61,'PRD0138','Felicity IVGM80KHP3G1 Three-Phase Hybrid Inverter 80kW','Felicity IVGM80KHP3G1 Three-Phase Hybrid Inverter 80kW',NULL,'inverter','material','Felicity','IVGM80KHP3G1','80 kW three-phase hybrid inverter / 160-950 Vdc battery / 8 MPPT / 160 kW DC input / IP66','{\"mppt\": 8, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"altitude\": \"4000 m\", \"rated_kw\": 80, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP66\", \"dimensions\": \"1250×796×364 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"mppt_strings\": \"1 string per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"net_weight_kg\": 151.6, \"battery_inputs\": 2, \"max_efficiency\": 98.8, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"160-950Vdc\", \"euro_efficiency\": 98.2, \"grid_regulation\": \"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110\", \"gross_weight_kg\": 208.5, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 160000, \"surge_protection\": \"Type II (DC), Type III (AC)\", \"package_dimension\": \"1410×970×652 mm\", \"max_charge_current\": \"120A+120A\", \"max_output_current\": \"127.5A\", \"mppt_voltage_range\": \"150-950Vdc\", \"operating_humidity\": \"0-100% (non-condensing)\", \"pv_max_input_power\": \"160kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"8×45A\", \"pv_max_input_voltage\": \"1000Vdc\", \"rated_output_current\": \"116A\", \"max_discharge_current\": \"120A+120A\", \"rated_power_battery_w\": 80000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"444-950Vdc\", \"max_ac_input_output_power\": \"88kVA\", \"max_ac_passthrough_current\": \"270A\", \"pv_max_short_circuit_current\": \"8×68A\", \"pv_max_input_power_per_tracker\": \"20kW\", \"max_output_overcurrent_protection\": \"218A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:34','2026-12-15 11:37:07'),(62,'PRD0139','Felicity IVGM100KHP3G1 Three-Phase Hybrid Inverter 100kW','Felicity IVGM100KHP3G1 Three-Phase Hybrid Inverter 100kW',NULL,'inverter','material','Felicity','IVGM100KHP3G1','100 kW three-phase hybrid inverter / 160-950 Vdc battery / 10 MPPT / 200 kW DC input / IP66','{\"mppt\": 10, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"altitude\": \"4000 m\", \"rated_kw\": 100, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP66\", \"dimensions\": \"1250×796×364 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"mppt_strings\": \"1 string per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"net_weight_kg\": 151.6, \"battery_inputs\": 2, \"max_efficiency\": 98.8, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"160-950Vdc\", \"euro_efficiency\": 98.2, \"grid_regulation\": \"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110\", \"gross_weight_kg\": 208.5, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 200000, \"surge_protection\": \"Type II (DC), Type III (AC)\", \"package_dimension\": \"1410×970×652 mm\", \"max_charge_current\": \"120A+120A\", \"max_output_current\": \"159.4A\", \"mppt_voltage_range\": \"150-950Vdc\", \"operating_humidity\": \"0-100% (non-condensing)\", \"pv_max_input_power\": \"200kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"10×45A\", \"pv_max_input_voltage\": \"1000Vdc\", \"rated_output_current\": \"145A\", \"max_discharge_current\": \"120A+120A\", \"rated_power_battery_w\": 100000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"444-950Vdc\", \"max_ac_input_output_power\": \"110kVA\", \"max_ac_passthrough_current\": \"270A\", \"pv_max_short_circuit_current\": \"10×68A\", \"pv_max_input_power_per_tracker\": \"20kW\", \"max_output_overcurrent_protection\": \"270A\"}','pcs',0.00,0.00,4,'inactive','2026-12-07 07:08:34','2026-12-15 11:37:07'),(63,'PRD0140','Felicity IVGM125KHP3G1 Three-Phase Hybrid Inverter 125kW','Felicity IVGM125KHP3G1 Three-Phase Hybrid Inverter 125kW',NULL,'inverter','material','Felicity','IVGM125KHP3G1','125 kW three-phase hybrid inverter / 160-950 Vdc battery / 10 MPPT / 250 kW DC input / IP66','{\"mppt\": 10, \"thdi\": \"<3% (at rated power)\", \"phases\": \"Three phase (3L+N+PE)\", \"cooling\": \"Smart cooling\", \"altitude\": \"4000 m\", \"rated_kw\": 125, \"topology\": \"3L+N+PE\", \"waveform\": \"Pure sine wave\", \"ip_rating\": \"IP66\", \"dimensions\": \"1250×796×364 mm\", \"output_freq\": \"50Hz/60Hz\", \"protections\": \"Integrated (PV/battery reverse polarity, lightning, DC component detection, insulation monitoring, residual current, arc fault monitoring (optional), output overcurrent/short circuit/overvoltage, RCD, overheat, anti-islanding, AC lightning)\", \"battery_type\": \"LFP (LiFePO4)\", \"mppt_strings\": \"1 string per MPPT\", \"phases_count\": 3, \"power_factor\": \"0.8 leading to 0.8 lagging\", \"certification\": \"IEC/EN 61000-6-1/2/3/4, IEC/EN 62109-1, IEC/EN 62109-2\", \"net_weight_kg\": 151.6, \"battery_inputs\": 2, \"max_efficiency\": 98.8, \"operating_temp\": \"-40~+60°C (>45°C derating)\", \"output_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"pv_charge_mode\": \"MPPT\", \"battery_voltage\": \"160-950Vdc\", \"euro_efficiency\": 98.2, \"grid_regulation\": \"IEC 61727, IEC 62116, CEI 0-21, EN 50549, NRS 097, RD 140, UNE 217002, OVE-Richtlinie R25, G99, VDE-AR-N 4110\", \"gross_weight_kg\": 208.5, \"mppt_efficiency\": 99.9, \"peak_power_note\": \"1.5 times rated power, 10 s\", \"input_freq_range\": \"45-55Hz / 55-65Hz\", \"rated_power_pv_w\": 250000, \"surge_protection\": \"Type II (DC), Type III (AC)\", \"package_dimension\": \"1410×970×652 mm\", \"max_charge_current\": \"120A+120A\", \"max_output_current\": \"198.6A\", \"mppt_voltage_range\": \"150-950Vdc\", \"operating_humidity\": \"0-100% (non-condensing)\", \"pv_max_input_power\": \"250kW\", \"pv_start_up_voltage\": \"180Vdc\", \"rated_input_voltage\": \"220/380VAC, 230/400VAC (-20%~+15%)\", \"dc_injection_current\": \"<0.5% In\", \"overvoltage_category\": \"OVC II (DC), OVC III (AC)\", \"pv_max_input_current\": \"10×45A\", \"pv_max_input_voltage\": \"1000Vdc\", \"rated_output_current\": \"181.2A\", \"max_discharge_current\": \"120A+120A\", \"rated_power_battery_w\": 125000, \"rated_pv_input_voltage\": \"600Vdc\", \"mppt_best_voltage_range\": \"555-950Vdc\", \"max_ac_input_output_power\": \"137kVA\", \"max_ac_passthrough_current\": \"270A\", \"pv_max_short_circuit_current\": \"10×68A\", \"pv_max_input_power_per_tracker\": \"25kW\", \"max_output_overcurrent_protection\": \"270A\"}','pcs',9000.00,6300.00,4,'active','2026-12-07 07:08:34','2026-12-15 11:37:07'),(64,'PRD0141','CECEP CEC6-66E-710TDV Bifacial Module 710W','CECEP CEC6-66E-710TDV Bifacial Module 710W',NULL,'module','material','CECEP','CEC6-66E-710TDV','710W monocrystalline bifacial double-glass, 132 cells (6×22) / efficiency 22.9% / 2384×1303×33/35 mm / bifaciality 70±5%','{\"nmot\": \"42±2°C\", \"cable\": \"280 mm (customizable)\", \"cells\": 132, \"imp_a\": 17.36, \"isc_a\": 18.4, \"vmp_v\": 40.9, \"voc_v\": 49, \"packing\": \"33 pcs/pallet, 18 pallets/40HQ, 594 pcs/40HQ\", \"power_w\": 710, \"width_mm\": 1303, \"cell_type\": \"210×105mm monocrystalline silicon solar cells\", \"height_mm\": 2384, \"weight_kg\": 38.3, \"efficiency\": 22.9, \"bifaciality\": \"70±5%\", \"cell_layout\": \"6×22\", \"front_glass\": \"2.0 mm low-iron tempered glass with high light transmittance\", \"junction_box\": \"IP68\", \"thickness_mm\": null, \"mounting_hole\": \"400×1264, 790×1264, 1400×1264 mm\", \"operating_temp\": \"-40~+85°C\", \"temp_coeff_isc\": \"0.045%/°C\", \"temp_coeff_voc\": \"-0.25%/°C\", \"test_condition\": \"STC (25°C, AM1.5, 1000W/m²)\", \"max_series_fuse\": \"25A\", \"power_tolerance\": \"0/+5W\", \"temp_coeff_pmax\": \"-0.30%/°C\", \"max_system_voltage\": \"1500V DC\", \"bifacial_gain_reference\": \"Reference 700W model: +5% 735W, +10% 770W, +15% 805W, +20% 840W, +25% 875W\"}','pcs',127.14,89.00,6,'active','2026-12-07 07:08:34','2026-12-08 10:18:45'),(66,'PRD0142','Felicity IVEM8048-II ç¦»ç½‘é€†å˜å™¨ 8kW','Felicity IVEM8048-II Off-Grid Inverter 8kW',NULL,'inverter','material','Felicity','IVEM8048-II','8 kW off-grid inverter / 48 V / MPPT / 10000 W PV input / parallel up to 6 units','{\"parallel\": \"Up to 6 units\", \"waveform\": \"Pure sine wave\", \"dimensions\": \"607Ã—464Ã—141 mm\", \"input_freq\": \"50Hz/60Hz (auto detection)\", \"output_freq\": \"50Hz/60HzÂ±0.3Hz (adjustable)\", \"storage_temp\": \"-15~+60Â°C\", \"surge_rating\": \"2Ã— rated power for 5s\", \"net_weight_kg\": 23.7, \"rated_power_w\": 8000, \"transfer_time\": \"10ms (UPS) / 20ms (Appliances); parallel 50ms\", \"operating_temp\": \"-10~+50Â°C\", \"output_voltage\": \"230VacÂ±5%\", \"pv_charge_mode\": \"MPPT\", \"rated_power_va\": 8000, \"battery_voltage\": \"48Vdc\", \"peak_efficiency\": 94.5, \"charge_algorithm\": \"Three stage: Boost CC -> Boost CV -> Float\", \"low_battery_alarm\": \"45.0V (<50% load) / 44.0V (â‰¥50% load)\", \"package_dimension\": \"712Ã—582Ã—259 mm\", \"cold_start_voltage\": \"46V\", \"pv_max_input_power\": \"10000W (5000W for single PV)\", \"high_dc_alarm_fault\": \"62VÂ±0.4V (recovery 56.4VÂ±0.4V)\", \"low_line_disconnect\": \"170VacÂ±7V (UPS) / 90VacÂ±7V (Appliances)\", \"overload_protection\": \"5s@â‰¥150% load; 10s@105%~150% load\", \"battery_type_setting\": \"AGM 56.4V/54V; Flooded 58.4V/54V; Self-defined/Lithium adjustable up to 60V\", \"high_line_disconnect\": \"280VacÂ±7V\", \"line_mode_efficiency\": \">95%\", \"low_battery_shutdown\": \"43.0V (<50% load) / 42.0V (â‰¥50% load)\", \"max_ac_input_voltage\": \"280Vac\", \"pv_max_input_current\": \"20AÃ—2 (max 40A)\", \"pv_max_input_voltage\": \"500Vdc\", \"nominal_input_voltage\": \"230Vac\", \"ac_input_voltage_range\": \"90-280Vac\", \"pv_min_startup_voltage\": \"100V\", \"pv_voltage_working_range\": \"90-450Vdc\", \"max_solar_charging_current\": \"150A\", \"max_utility_charge_current\": \"150A (adjustable 10-150A, step 1A)\", \"max_bypass_overload_current\": \"53A\", \"pass_through_without_battery\": true, \"max_smart_load_output_current\": \"40A\", \"max_charge_current_pv_grid_gen\": \"150A\", \"max_inverter_rectifier_current\": \"40A/8000W\", \"capable_starting_electric_motor\": true}','pcs',685.71,480.00,4,'active','2026-12-15 11:37:07','2026-12-15 11:37:07'),(67,'PRD0143','Felicity IVEM12048-II ç¦»ç½‘é€†å˜å™¨ 12kW','Felicity IVEM12048-II Off-Grid Inverter 12kW',NULL,'inverter','material','Felicity','IVEM12048-II','12 kW off-grid inverter / 48 V / MPPT / 15000 W PV input / parallel up to 6 units','{\"parallel\": \"Up to 6 units\", \"waveform\": \"Pure sine wave\", \"dimensions\": \"634Ã—476Ã—141 mm\", \"input_freq\": \"50Hz/60Hz (auto detection)\", \"output_freq\": \"50Hz/60HzÂ±0.3Hz (adjustable)\", \"storage_temp\": \"-15~+60Â°C\", \"surge_rating\": \"2Ã— rated power for 5s\", \"net_weight_kg\": 26.8, \"rated_power_w\": 12000, \"transfer_time\": \"10ms (UPS) / 20ms (Appliances); parallel 50ms\", \"operating_temp\": \"-10~+50Â°C\", \"output_voltage\": \"230VacÂ±5%\", \"pv_charge_mode\": \"MPPT\", \"rated_power_va\": 12000, \"battery_voltage\": \"48Vdc\", \"peak_efficiency\": 94.5, \"charge_algorithm\": \"Three stage: Boost CC -> Boost CV -> Float\", \"low_battery_alarm\": \"45.0V (<50% load) / 44.0V (â‰¥50% load)\", \"package_dimension\": \"706Ã—594Ã—258 mm\", \"cold_start_voltage\": \"46V\", \"pv_max_input_power\": \"15000W (7500W for single PV)\", \"high_dc_alarm_fault\": \"62VÂ±0.4V (recovery 56.4VÂ±0.4V)\", \"low_line_disconnect\": \"170VacÂ±7V (UPS) / 90VacÂ±7V (Appliances)\", \"overload_protection\": \"5s@â‰¥150% load; 10s@105%~150% load\", \"battery_type_setting\": \"AGM 56.4V/54V; Flooded 58.4V/54V; Self-defined/Lithium adjustable up to 60V\", \"high_line_disconnect\": \"280VacÂ±7V\", \"line_mode_efficiency\": \">95%\", \"low_battery_shutdown\": \"43.0V (<50% load) / 42.0V (â‰¥50% load)\", \"max_ac_input_voltage\": \"280Vac\", \"pv_max_input_current\": \"27AÃ—2 (max 54A)\", \"pv_max_input_voltage\": \"500Vdc\", \"nominal_input_voltage\": \"230Vac\", \"output_power_derating\": \"AC input <180V derate; DC input <55V derate to 75%\", \"ac_input_voltage_range\": \"90-280Vac\", \"pv_min_startup_voltage\": \"100V\", \"pv_voltage_working_range\": \"90-450Vdc\", \"max_solar_charging_current\": \"240A\", \"max_utility_charge_current\": \"240A (adjustable 10-240A, step 1A)\", \"max_bypass_overload_current\": \"78A\", \"pass_through_without_battery\": true, \"max_smart_load_output_current\": \"60A\", \"max_charge_current_pv_grid_gen\": \"240A\", \"max_inverter_rectifier_current\": \"60A/12000W\", \"capable_starting_electric_motor\": true}','pcs',828.57,580.00,4,'active','2026-12-15 11:37:07','2026-12-15 11:37:07');
/*!40000 ALTER TABLE `products` ENABLE KEYS */;

--
-- Table structure for table `project_assembly_tasks`
--

DROP TABLE IF EXISTS `project_assembly_tasks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_assembly_tasks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `assembly_name` varchar(120) DEFAULT NULL,
  `assembly_type` varchar(40) DEFAULT NULL,
  `purpose` varchar(200) DEFAULT NULL,
  `material_source` varchar(20) DEFAULT NULL,
  `purchase_supplier` varchar(120) DEFAULT NULL,
  `purchase_amount` decimal(12,2) DEFAULT NULL,
  `issue_id` bigint unsigned DEFAULT NULL,
  `box_product_id` bigint unsigned DEFAULT NULL,
  `assigned_to` bigint unsigned DEFAULT NULL,
  `assigned_name` varchar(80) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `components` json DEFAULT NULL,
  `test_results` json DEFAULT NULL,
  `factory_test_passed` tinyint NOT NULL DEFAULT '0',
  `factory_tested_at` datetime DEFAULT NULL,
  `factory_tested_by_name` varchar(80) DEFAULT NULL,
  `remark` varchar(1000) DEFAULT NULL,
  `started_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_assembly_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_assembly_tasks`
--

/*!40000 ALTER TABLE `project_assembly_tasks` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_assembly_tasks` ENABLE KEYS */;

--
-- Table structure for table `project_change_orders`
--

DROP TABLE IF EXISTS `project_change_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_change_orders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `change_no` varchar(40) NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `scope` varchar(1000) NOT NULL,
  `reason` varchar(500) DEFAULT NULL,
  `price_delta` decimal(14,2) NOT NULL DEFAULT '0.00',
  `days_delta` int NOT NULL DEFAULT '0',
  `customer_confirm_file_id` bigint unsigned DEFAULT NULL,
  `customer_confirmed_by` bigint unsigned DEFAULT NULL,
  `customer_confirmed_by_name` varchar(80) DEFAULT NULL,
  `customer_confirmed_at` datetime DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending_customer',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_change_orders_no` (`change_no`),
  KEY `idx_change_orders_project` (`project_id`,`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_change_orders`
--

/*!40000 ALTER TABLE `project_change_orders` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_change_orders` ENABLE KEYS */;

--
-- Table structure for table `project_commissioning_checks`
--

DROP TABLE IF EXISTS `project_commissioning_checks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_commissioning_checks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `check_type` varchar(20) NOT NULL,
  `checklist` json NOT NULL,
  `ct_installed` tinyint(1) NOT NULL DEFAULT '0',
  `result` varchar(20) NOT NULL DEFAULT 'draft',
  `remark` varchar(1000) DEFAULT NULL,
  `checked_by` bigint unsigned DEFAULT NULL,
  `checked_by_name` varchar(80) DEFAULT NULL,
  `checked_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_commissioning_project_type` (`project_id`,`check_type`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_commissioning_checks`
--

/*!40000 ALTER TABLE `project_commissioning_checks` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_commissioning_checks` ENABLE KEYS */;

--
-- Table structure for table `project_compliance_checks`
--

DROP TABLE IF EXISTS `project_compliance_checks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_compliance_checks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `ownership_type` varchar(20) NOT NULL DEFAULT 'unknown',
  `needs_permission` tinyint NOT NULL DEFAULT '0',
  `permission_status` varchar(20) NOT NULL DEFAULT 'none',
  `permission_file_id` bigint unsigned DEFAULT NULL,
  `note` varchar(500) DEFAULT NULL,
  `checked_by` bigint unsigned DEFAULT NULL,
  `checked_by_name` varchar(80) DEFAULT NULL,
  `checked_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_compliance_check_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_compliance_checks`
--

/*!40000 ALTER TABLE `project_compliance_checks` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_compliance_checks` ENABLE KEYS */;

--
-- Table structure for table `project_construction_preparations`
--

DROP TABLE IF EXISTS `project_construction_preparations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_construction_preparations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `estimated_days` int DEFAULT NULL,
  `committed_days` int DEFAULT NULL,
  `milestones` json DEFAULT NULL,
  `method_statement` varchar(2000) DEFAULT NULL,
  `structural_briefing` varchar(2000) DEFAULT NULL,
  `structural_briefed_by` bigint unsigned DEFAULT NULL,
  `structural_briefed_at` datetime DEFAULT NULL,
  `electrical_briefing` varchar(2000) DEFAULT NULL,
  `electrical_briefed_by` bigint unsigned DEFAULT NULL,
  `electrical_briefed_at` datetime DEFAULT NULL,
  `captain_confirmed_by` bigint unsigned DEFAULT NULL,
  `captain_confirmed_by_name` varchar(80) DEFAULT NULL,
  `captain_confirmed_at` datetime DEFAULT NULL,
  `schedule_confirmed_by` bigint unsigned DEFAULT NULL,
  `schedule_confirmed_by_name` varchar(80) DEFAULT NULL,
  `schedule_confirmed_at` datetime DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_construction_preparation_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_construction_preparations`
--

/*!40000 ALTER TABLE `project_construction_preparations` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_construction_preparations` ENABLE KEYS */;

--
-- Table structure for table `project_costs`
--

DROP TABLE IF EXISTS `project_costs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_costs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `type` varchar(30) NOT NULL DEFAULT 'material',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `ref_type` varchar(30) DEFAULT NULL,
  `ref_id` bigint unsigned DEFAULT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_project_costs_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_costs`
--

/*!40000 ALTER TABLE `project_costs` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_costs` ENABLE KEYS */;

--
-- Table structure for table `project_customer_trainings`
--

DROP TABLE IF EXISTS `project_customer_trainings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_customer_trainings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `trained_at` datetime DEFAULT NULL,
  `topics` json NOT NULL,
  `trainer_id` bigint unsigned DEFAULT NULL,
  `trainer_name` varchar(80) DEFAULT NULL,
  `customer_name` varchar(120) DEFAULT NULL,
  `customer_confirmed_by` bigint unsigned DEFAULT NULL,
  `customer_confirmed_by_name` varchar(80) DEFAULT NULL,
  `customer_confirmed_at` datetime DEFAULT NULL,
  `signature_file_id` bigint unsigned DEFAULT NULL,
  `remark` varchar(1000) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_customer_training_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_customer_trainings`
--

/*!40000 ALTER TABLE `project_customer_trainings` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_customer_trainings` ENABLE KEYS */;

--
-- Table structure for table `project_engineers`
--

DROP TABLE IF EXISTS `project_engineers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_engineers` (
  `project_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `role_type` enum('electrical','structural') NOT NULL,
  `engineer_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`project_id`,`user_id`),
  KEY `idx_project_engineers_user` (`user_id`),
  KEY `idx_project_engineers_role` (`project_id`,`role_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_engineers`
--

/*!40000 ALTER TABLE `project_engineers` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_engineers` ENABLE KEYS */;

--
-- Table structure for table `project_followups`
--

DROP TABLE IF EXISTS `project_followups`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_followups` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `follow_type` varchar(20) NOT NULL,
  `due_date` date NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `done_at` datetime DEFAULT NULL,
  `generation_kwh` decimal(14,2) DEFAULT NULL,
  `feedback` varchar(1000) DEFAULT NULL,
  `operator_id` bigint unsigned DEFAULT NULL,
  `operator_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_followup_project_type` (`project_id`,`follow_type`),
  KEY `idx_followup_due` (`due_date`,`status`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_followups`
--

/*!40000 ALTER TABLE `project_followups` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_followups` ENABLE KEYS */;

--
-- Table structure for table `project_requirement_sheets`
--

DROP TABLE IF EXISTS `project_requirement_sheets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_requirement_sheets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `revision` int NOT NULL DEFAULT '1',
  `appliances` json DEFAULT NULL,
  `daily_usage_kwh` decimal(12,2) NOT NULL DEFAULT '0.00',
  `night_usage_kwh` decimal(12,2) NOT NULL DEFAULT '0.00',
  `site_type` varchar(20) NOT NULL DEFAULT 'roof',
  `has_main_power` tinyint NOT NULL DEFAULT '0',
  `meter_verified` tinyint NOT NULL DEFAULT '0',
  `meter_reference` varchar(160) DEFAULT NULL,
  `capacity_kw` decimal(12,3) NOT NULL DEFAULT '0.000',
  `summary` varchar(2000) DEFAULT NULL,
  `prescreen_status` varchar(20) NOT NULL DEFAULT 'pending',
  `prescreen_note` varchar(500) DEFAULT NULL,
  `prescreened_by` bigint unsigned DEFAULT NULL,
  `prescreened_by_name` varchar(80) DEFAULT NULL,
  `prescreened_at` datetime DEFAULT NULL,
  `confirm_channel` varchar(20) DEFAULT NULL,
  `signature_file_id` bigint unsigned DEFAULT NULL,
  `customer_name` varchar(120) DEFAULT NULL,
  `confirmed_by` bigint unsigned DEFAULT NULL,
  `confirmed_by_name` varchar(80) DEFAULT NULL,
  `confirmed_at` datetime DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_requirement_sheet_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_requirement_sheets`
--

/*!40000 ALTER TABLE `project_requirement_sheets` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_requirement_sheets` ENABLE KEYS */;

--
-- Table structure for table `project_safety_briefings`
--

DROP TABLE IF EXISTS `project_safety_briefings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_safety_briefings` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `topics` json DEFAULT NULL,
  `attendees` json DEFAULT NULL,
  `file_ids` json DEFAULT NULL,
  `briefing_at` datetime DEFAULT NULL,
  `briefed_by` bigint unsigned DEFAULT NULL,
  `briefed_by_name` varchar(80) DEFAULT NULL,
  `captain_confirmed_by` bigint unsigned DEFAULT NULL,
  `captain_confirmed_by_name` varchar(80) DEFAULT NULL,
  `captain_confirmed_at` datetime DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `remark` varchar(1000) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_safety_briefing_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_safety_briefings`
--

/*!40000 ALTER TABLE `project_safety_briefings` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_safety_briefings` ENABLE KEYS */;

--
-- Table structure for table `project_solution_confirmations`
--

DROP TABLE IF EXISTS `project_solution_confirmations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_solution_confirmations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `product_id` bigint unsigned DEFAULT NULL,
  `product_code` varchar(40) DEFAULT NULL,
  `product_name` varchar(160) DEFAULT NULL,
  `capacity_kw` decimal(12,3) NOT NULL DEFAULT '0.000',
  `reason` varchar(500) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `customer_name` varchar(120) DEFAULT NULL,
  `confirmed_by` bigint unsigned DEFAULT NULL,
  `confirmed_by_name` varchar(80) DEFAULT NULL,
  `confirmed_at` datetime DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_solution_confirmation_project` (`project_id`,`id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_solution_confirmations`
--

/*!40000 ALTER TABLE `project_solution_confirmations` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_solution_confirmations` ENABLE KEYS */;

--
-- Table structure for table `project_stage_controls`
--

DROP TABLE IF EXISTS `project_stage_controls`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_stage_controls` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `stage` varchar(30) NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'open',
  `opened_by` bigint unsigned DEFAULT NULL,
  `opened_by_name` varchar(80) DEFAULT NULL,
  `opened_at` datetime DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_stage_project` (`project_id`,`stage`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_stage_controls`
--

/*!40000 ALTER TABLE `project_stage_controls` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_stage_controls` ENABLE KEYS */;

--
-- Table structure for table `project_survey_appointments`
--

DROP TABLE IF EXISTS `project_survey_appointments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `project_survey_appointments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `scheduled_at` datetime NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'scheduled',
  `customer_name` varchar(120) DEFAULT NULL,
  `customer_confirmed_by` bigint unsigned DEFAULT NULL,
  `customer_confirmed_by_name` varchar(80) DEFAULT NULL,
  `customer_confirmed_at` datetime DEFAULT NULL,
  `structural_arrived_at` datetime DEFAULT NULL,
  `electrical_arrived_at` datetime DEFAULT NULL,
  `reminder_sent_at` datetime DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_survey_appointment_project` (`project_id`),
  KEY `idx_survey_appointment_reminder` (`scheduled_at`,`reminder_sent_at`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `project_survey_appointments`
--

/*!40000 ALTER TABLE `project_survey_appointments` DISABLE KEYS */;
/*!40000 ALTER TABLE `project_survey_appointments` ENABLE KEYS */;

--
-- Table structure for table `projects`
--

DROP TABLE IF EXISTS `projects`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `projects` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_no` varchar(40) NOT NULL,
  `sales_order_id` bigint unsigned DEFAULT NULL,
  `store_id` bigint unsigned NOT NULL,
  `customer_id` bigint unsigned DEFAULT NULL,
  `customer_name` varchar(120) NOT NULL,
  `customer_phone` varchar(40) DEFAULT NULL,
  `customer_address` varchar(255) DEFAULT NULL,
  `capacity_kw` decimal(12,3) NOT NULL DEFAULT '0.000',
  `system_type` varchar(30) NOT NULL DEFAULT 'roof',
  `status` varchar(30) NOT NULL DEFAULT 'created',
  `sales_user_id` bigint unsigned DEFAULT NULL,
  `sales_user_name` varchar(80) DEFAULT NULL,
  `surveyor_id` bigint unsigned DEFAULT NULL,
  `surveyor_name` varchar(80) DEFAULT NULL,
  `crew_id` bigint unsigned DEFAULT NULL,
  `captain_user_id` bigint unsigned DEFAULT NULL,
  `captain_name` varchar(80) DEFAULT NULL,
  `contract_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `remark` varchar(500) DEFAULT NULL,
  `requirements` varchar(1000) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_projects_no` (`project_no`),
  KEY `idx_projects_store` (`store_id`),
  KEY `idx_projects_status` (`status`),
  KEY `idx_projects_surveyor` (`surveyor_id`),
  KEY `idx_projects_captain` (`captain_user_id`),
  KEY `idx_projects_order` (`sales_order_id`)
) ENGINE=InnoDB AUTO_INCREMENT=18 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `projects`
--

/*!40000 ALTER TABLE `projects` DISABLE KEYS */;
INSERT INTO `projects` VALUES (1,'PJ202612-0001',1,3,1,'beckham','0122222',NULL,10.000,'roof','created',13,'Ngorn Veth',NULL,NULL,NULL,NULL,NULL,0.00,NULL,NULL,13,'2026-12-01 09:39:01','2026-12-01 09:39:01'),(2,'PJ202612-0002',2,3,2,'Sokong','081983022','kampot',0.000,'roof','created',13,'Ngorn Veth',NULL,NULL,NULL,NULL,NULL,0.00,NULL,NULL,13,'2026-12-01 10:01:55','2026-12-01 10:01:55'),(8,'PJ202612-0007',7,3,11,'Veth','+855977130264','kampot',0.000,'roof','surveyed',13,'Ngorn Veth',19,'TEST结构',NULL,NULL,NULL,0.00,NULL,NULL,13,'2026-12-02 03:39:39','2026-12-02 07:48:41'),(10,'PJ202612-0009',9,3,14,'sandra','+85512333333','kampot',0.000,'roof','surveying',13,'Ngorn Veth',19,'TEST结构',NULL,NULL,NULL,0.00,NULL,NULL,13,'2026-12-02 09:08:37','2026-12-03 09:00:56'),(11,'PJ202612-0010',NULL,3,14,'sandra','+85512333333','kampot',7.000,'roof','cancelled',13,'Ngorn Veth',NULL,NULL,NULL,NULL,NULL,0.00,NULL,NULL,13,'2026-12-02 09:47:53','2026-12-15 12:08:52'),(17,'PJ202612-0016',NULL,3,44,'Tester','+855111111111','Kampot',10.100,'ground','created',13,'Ngorn Veth',NULL,NULL,NULL,NULL,NULL,0.00,NULL,NULL,13,'2026-12-16 03:08:26','2026-12-16 03:08:26');
/*!40000 ALTER TABLE `projects` ENABLE KEYS */;

--
-- Table structure for table `prospect_levels`
--

DROP TABLE IF EXISTS `prospect_levels`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `prospect_levels` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(80) NOT NULL,
  `name_en` varchar(120) DEFAULT NULL,
  `name_km` varchar(120) DEFAULT NULL,
  `description` varchar(500) DEFAULT NULL,
  `description_zh` varchar(500) DEFAULT NULL,
  `description_en` varchar(500) DEFAULT NULL,
  `description_km` varchar(500) DEFAULT NULL,
  `sort` int NOT NULL DEFAULT '0',
  `min_score` int DEFAULT NULL,
  `max_score` int DEFAULT NULL,
  `recommended_package` varchar(80) DEFAULT NULL,
  `response_hours` int DEFAULT NULL,
  `schedule_policy` varchar(255) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_customer_levels_code` (`code`),
  UNIQUE KEY `uk_customer_levels_name` (`name`),
  KEY `idx_customer_levels_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `prospect_levels`
--

/*!40000 ALTER TABLE `prospect_levels` DISABLE KEYS */;
INSERT INTO `prospect_levels` VALUES (1,'LV0001','A级高价值重点客户','Grade A - High-Value Key Customer','កម្រិត A - អតិថិជនសំខាន់តម្លៃខ្ពស់','Priority survey and installation; Pro package recommended; 24-hour response; priority after-sales service.','优先勘测施工、主推Pro套餐、24h响应、优先售后','Priority survey and installation; Pro package recommended; 24-hour response; priority after-sales service.','ការស្ទង់មតិ និងការដំឡើងអាទិភាព; កញ្ចប់ Pro ត្រូវបានណែនាំ; ឆ្លើយតបក្នុងរយៈពេល 24 ម៉ោង; សេវាកម្មក្រោយការលក់អាទិភាព។',10,80,100,'Pro',24,'Priority scheduling','active',NULL,NULL,'2026-12-07 09:06:41','2026-12-07 09:06:42'),(2,'LV0002','B级标准优质客户','Grade B - Standard Quality Customer','កម្រិត B - អតិថិជនគុណភាពស្តង់ដារ','Regular scheduling; Smart package recommended; 48-hour response.','常规排期、主推Smart套餐、48h响应','Regular scheduling; Smart package recommended; 48-hour response.','ការរៀបចំកាលវិភាគធម្មតា; កញ្ចប់ Smart ត្រូវបានណែនាំ; ឆ្លើយតបក្នុងរយៈពេល 48 ម៉ោង។',20,60,79,'Smart',48,'Regular schedule','active',NULL,NULL,'2026-12-07 09:06:41','2026-12-11 10:53:57'),(3,'LV0003','C级潜力普通客户','Grade C - Potential Customer','កម្រិត C - អតិថិជនសក្តានុពល','Schedule in idle slots; Economic package recommended; arranged within 3-7 days.','空档施工、主推Economic套餐、3-7天安排','Schedule in idle slots; Economic package recommended; arranged within 3-7 days.','រៀបចំកាលវិភាគនៅពេលទំនេរ; កញ្ចប់ Economic ត្រូវបានណែនាំ; រៀបចំក្នុងរយៈពេល 3-7 ថ្ងៃ។',30,40,59,'Economic',72,'Arrange within 3-7 days','active',NULL,NULL,'2026-12-07 09:06:41','2026-12-11 10:53:57'),(4,'LV0004','D级低价值/风险客户','Grade D - Low-Value / Risk Customer','កម្រិត D - អតិថិជនតម្លៃទាប/ហានិភ័យ','No proactive on-site scheduling; online support only.','不主动上门排工、仅线上答疑','No proactive on-site scheduling; online support only.','មិនមានការរៀបចំកាលវិភាគទៅទីតាំងដោយសកម្ម; គាំទ្រតាមអនឡាញតែប៉ុណ្ណោះ។',40,0,39,NULL,NULL,'No proactive on-site scheduling','active',NULL,NULL,'2026-12-07 09:06:42','2026-12-11 10:53:57');
/*!40000 ALTER TABLE `prospect_levels` ENABLE KEYS */;

--
-- Table structure for table `prospects`
--

DROP TABLE IF EXISTS `prospects`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `prospects` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `prospect_no` varchar(40) NOT NULL,
  `lead_id` bigint unsigned DEFAULT NULL,
  `customer_id` bigint unsigned DEFAULT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `name` varchar(120) NOT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `email` varchar(120) DEFAULT NULL,
  `source` varchar(40) DEFAULT NULL,
  `level_id` bigint unsigned DEFAULT NULL,
  `level_name` varchar(80) DEFAULT NULL,
  `level_score` int DEFAULT NULL,
  `quiz_willingness` int DEFAULT NULL,
  `quiz_requirement` int DEFAULT NULL,
  `quiz_budget` int DEFAULT NULL,
  `quiz_timeline` int DEFAULT NULL,
  `quiz_authority` int DEFAULT NULL,
  `quiz_total` int DEFAULT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'in_progress',
  `owner_user_id` bigint unsigned DEFAULT NULL,
  `owner_user_name` varchar(80) DEFAULT NULL,
  `expected_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `quoted_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `won_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `lost_reason` varchar(255) DEFAULT NULL,
  `on_hold_reason` varchar(255) DEFAULT NULL,
  `qualified_at` datetime DEFAULT NULL,
  `won_at` datetime DEFAULT NULL,
  `lost_at` datetime DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_prospects_no` (`prospect_no`),
  UNIQUE KEY `uk_prospects_lead` (`lead_id`),
  KEY `idx_prospects_store_status` (`store_id`,`status`),
  KEY `idx_prospects_owner` (`owner_user_id`),
  KEY `idx_prospects_customer` (`customer_id`),
  KEY `idx_prospects_won_at` (`won_at`),
  KEY `idx_prospects_level` (`level_id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `prospects`
--

/*!40000 ALTER TABLE `prospects` DISABLE KEYS */;
INSERT INTO `prospects` VALUES (1,'PR000001',1,18,3,'Maurizio',NULL,NULL,'referral',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'in_progress',13,'Ngorn Veth',0.00,0.00,0.00,NULL,NULL,'2026-12-08 17:53:09','2026-12-08 17:53:09',NULL,1,'系统管理员','2026-12-08 09:53:09','2026-12-13 14:30:26'),(2,'PR000002',2,17,3,'July Cafe',NULL,NULL,'referral',2,'B级标准优质客户',70,10,20,10,20,10,70,'in_progress',13,'Ngorn Veth',0.00,0.00,0.00,NULL,NULL,'2026-12-08 17:50:27','2026-12-08 17:50:27',NULL,1,'系统管理员','2026-12-08 09:50:27','2026-12-14 09:44:14');
/*!40000 ALTER TABLE `prospects` ENABLE KEYS */;

--
-- Table structure for table `quotes`
--

DROP TABLE IF EXISTS `quotes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `quotes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `quote_no` varchar(40) NOT NULL,
  `version` int NOT NULL DEFAULT '1',
  `items` json NOT NULL,
  `total_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `discount_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `final_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `remark` varchar(500) DEFAULT NULL,
  `payment_terms` json DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `approved_by` bigint unsigned DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_quotes_no` (`quote_no`),
  KEY `idx_quotes_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `quotes`
--

/*!40000 ALTER TABLE `quotes` DISABLE KEYS */;
/*!40000 ALTER TABLE `quotes` ENABLE KEYS */;

--
-- Table structure for table `receipts`
--

DROP TABLE IF EXISTS `receipts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `receipts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `receipt_no` varchar(40) NOT NULL,
  `project_id` bigint unsigned DEFAULT NULL,
  `sales_order_id` bigint unsigned DEFAULT NULL,
  `receivable_id` bigint unsigned DEFAULT NULL,
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `method` varchar(30) NOT NULL DEFAULT 'bank',
  `received_at` date DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'confirmed',
  `remark` varchar(255) DEFAULT NULL,
  `operator_id` bigint unsigned DEFAULT NULL,
  `operator_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_receipts_no` (`receipt_no`),
  KEY `idx_receipts_project` (`project_id`),
  KEY `idx_receipts_order` (`sales_order_id`)
) ENGINE=InnoDB AUTO_INCREMENT=18 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `receipts`
--

/*!40000 ALTER TABLE `receipts` DISABLE KEYS */;
INSERT INTO `receipts` VALUES (1,'RC20261201-0001',1,1,1,40.00,'bank','2026-12-01','confirmed','销售单定金',13,'Ngorn Veth','2026-12-01 09:39:01'),(2,'RC20261201-0002',2,2,2,2200.00,'bank','2026-12-01','confirmed','销售单定金',13,'Ngorn Veth','2026-12-01 10:01:55'),(3,'RC20261202-0001',8,7,3,1900.00,'bank','2026-12-02','confirmed','销售单定金',13,'Ngorn Veth','2026-12-02 03:39:39'),(8,'RC20261202-0006',10,9,8,1180.50,'bank','2026-12-02','confirmed','销售单定金',13,'Ngorn Veth','2026-12-02 09:08:37');
/*!40000 ALTER TABLE `receipts` ENABLE KEYS */;

--
-- Table structure for table `receivables`
--

DROP TABLE IF EXISTS `receivables`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `receivables` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned DEFAULT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `source_type` varchar(30) NOT NULL DEFAULT 'payment_plan',
  `source_id` bigint unsigned DEFAULT NULL,
  `name` varchar(120) NOT NULL,
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `received_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `due_date` date DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_receivables_project` (`project_id`),
  KEY `idx_receivables_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=20 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `receivables`
--

/*!40000 ALTER TABLE `receivables` DISABLE KEYS */;
INSERT INTO `receivables` VALUES (1,1,3,'sales_order',1,'销售定金',40.00,40.00,'2026-12-01','paid','2026-12-01 09:39:01','2026-12-01 09:39:01'),(2,2,3,'sales_order',2,'销售定金',2200.00,2200.00,'2026-12-01','paid','2026-12-01 10:01:55','2026-12-01 10:01:55'),(3,8,3,'sales_order',7,'销售定金',1900.00,1900.00,'2026-12-02','paid','2026-12-02 03:39:39','2026-12-02 03:39:39'),(8,10,3,'sales_order',9,'销售定金',1180.50,1180.50,'2026-12-02','paid','2026-12-02 09:08:37','2026-12-02 09:08:37'),(14,NULL,3,'sales_order',12,'销售定金',4645.94,4645.94,'2026-12-15','paid','2026-12-15 09:29:03','2026-12-15 09:29:03'),(15,NULL,3,'sales_order',13,'销售定金',4645.94,4645.94,'2026-12-15','paid','2026-12-15 09:29:08','2026-12-15 09:29:08');
/*!40000 ALTER TABLE `receivables` ENABLE KEYS */;

--
-- Table structure for table `register_codes`
--

DROP TABLE IF EXISTS `register_codes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `register_codes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `email` varchar(120) NOT NULL,
  `code_hash` varchar(120) NOT NULL,
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `attempts` int NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_register_codes_email` (`email`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `register_codes`
--

/*!40000 ALTER TABLE `register_codes` DISABLE KEYS */;
/*!40000 ALTER TABLE `register_codes` ENABLE KEYS */;

--
-- Table structure for table `role_permissions`
--

DROP TABLE IF EXISTS `role_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_permissions` (
  `role` varchar(40) NOT NULL,
  `permission_code` varchar(180) NOT NULL,
  `allowed` tinyint NOT NULL DEFAULT '1',
  `updated_by` bigint unsigned DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`role`,`permission_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `role_permissions`
--

/*!40000 ALTER TABLE `role_permissions` DISABLE KEYS */;
/*!40000 ALTER TABLE `role_permissions` ENABLE KEYS */;

--
-- Table structure for table `sales_order_items`
--

DROP TABLE IF EXISTS `sales_order_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sales_order_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` bigint unsigned NOT NULL,
  `product_id` bigint unsigned NOT NULL,
  `item_type` varchar(20) NOT NULL DEFAULT 'material',
  `product_code` varchar(40) DEFAULT NULL,
  `product_name` varchar(160) NOT NULL,
  `unit` varchar(20) DEFAULT NULL,
  `qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `unit_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `package_components` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sales_items_order` (`order_id`)
) ENGINE=InnoDB AUTO_INCREMENT=40 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sales_order_items`
--

/*!40000 ALTER TABLE `sales_order_items` DISABLE KEYS */;
INSERT INTO `sales_order_items` VALUES (11,7,29,'material','PRD0108','Shinefar SF-M18/G144 Bifacial Module 600W','pcs',6.000,114.29,685.74,NULL),(12,7,32,'material','PRD0110','Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh','pcs',1.000,2285.71,2285.71,NULL),(13,7,37,'material','PRD0115','PVF-1 Cable 6mm','m',12.000,1.86,22.32,NULL),(14,7,36,'material','PRD0114','PV Combination Box 4-2','pcs',1.000,107.14,107.14,NULL),(15,7,35,'material','PRD0113','PV Anti-loop Box 2-2','pcs',1.000,64.29,64.29,NULL),(16,7,24,'material','PRD0103','Techfine QD/QA Series Inverter 6248MH','pcs',1.000,403.09,403.09,NULL),(17,7,40,'material','PRD0118','DC Accessories 4 Strings','set',1.000,235.71,235.71,NULL),(18,8,38,'material','PRD0116','PVF-1 Cable 4mm','m',10.000,1.43,14.30,NULL),(19,9,32,'material','PRD0110','Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh','pcs',1.000,2285.71,2285.71,NULL);
/*!40000 ALTER TABLE `sales_order_items` ENABLE KEYS */;

--
-- Table structure for table `sales_orders`
--

DROP TABLE IF EXISTS `sales_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sales_orders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_no` varchar(40) NOT NULL,
  `store_id` bigint unsigned NOT NULL,
  `customer_id` bigint unsigned DEFAULT NULL,
  `customer_name` varchar(120) NOT NULL,
  `customer_phone` varchar(40) DEFAULT NULL,
  `customer_address` varchar(255) DEFAULT NULL,
  `total_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `deposit_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `paid_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `remark` varchar(500) DEFAULT NULL,
  `include_minor_items` tinyint(1) NOT NULL DEFAULT '0',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `confirmed_by` bigint unsigned DEFAULT NULL,
  `confirmed_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sales_orders_no` (`order_no`),
  KEY `idx_sales_orders_store` (`store_id`),
  KEY `idx_sales_orders_status` (`status`)
) ENGINE=InnoDB AUTO_INCREMENT=29 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sales_orders`
--

/*!40000 ALTER TABLE `sales_orders` DISABLE KEYS */;
INSERT INTO `sales_orders` VALUES (1,'SO20261201-0001',3,1,'beckham','0122222',NULL,2350.00,40.00,40.00,'draft',NULL,0,13,'Ngorn Veth',NULL,NULL,'2026-12-01 09:39:01','2026-12-01 09:39:01'),(2,'SO20261201-0002',3,2,'Sokong','081983022','kampot',4448.37,2200.00,2200.00,'draft',NULL,0,13,'Ngorn Veth',NULL,NULL,'2026-12-01 10:01:55','2026-12-01 10:01:55'),(7,'SO20261202-0001',3,11,'Veth','+855977130264','kampot',3804.00,1900.00,1900.00,'draft',NULL,0,13,'Ngorn Veth',NULL,NULL,'2026-12-02 03:39:39','2026-12-02 03:39:39'),(8,'SO20261202-0002',3,12,'TEST客户A','+855900000009','TEST Kampot E2E',14.30,10.00,10.00,'confirmed',NULL,0,1,'系统管理员',1,'2026-12-02 11:59:32','2026-12-02 03:59:17','2026-12-02 03:59:32'),(9,'SO20261202-0003',3,14,'sandra','+85512333333','kampot',2285.71,1180.50,1180.50,'confirmed',NULL,0,13,'Ngorn Veth',1,'2026-12-06 22:13:42','2026-12-02 09:08:37','2026-12-06 14:13:42');
/*!40000 ALTER TABLE `sales_orders` ENABLE KEYS */;

--
-- Table structure for table `schema_migrations`
--

DROP TABLE IF EXISTS `schema_migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `schema_migrations` (
  `filename` varchar(180) NOT NULL,
  `checksum` char(64) NOT NULL,
  `executed_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`filename`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `schema_migrations`
--

/*!40000 ALTER TABLE `schema_migrations` DISABLE KEYS */;
INSERT INTO `schema_migrations` VALUES ('001_init.sql','c9cffa7034fada90e601c9bdee86a5715276c75e385d056213bfce82d0e7e4ec','2026-11-29 09:17:22'),('002_aftersales.sql','26fe035947b17c9a578f3d8fcd6a2bdaa939748108c399726986731c4fa95bc5','2026-11-29 09:17:22'),('003_pdm.sql','87108ca3acc9c8078479c6045629bf3d4b5658a87b4982fc6f796c5b23c48e0a','2026-11-30 07:09:15'),('004_sync_sequences.sql','7f3607c46afae3a51ee9721740615f94ab5fcb82d70b9a3c8331c768df572c2f','2026-11-30 07:48:21'),('005_user_delete_codes.sql','0f20ab3ab2c16e6a85536d338052cce65404dc0ca5dc2a54d0a69e950e94505e','2026-11-30 09:00:40'),('006_login_codes.sql','e518bf3a08518490d06982a514ad066cf6ebfb1ee8c431a199ba930479e34b02','2026-11-30 10:27:19'),('007_register_codes.sql','2fb482fd7a82cbfc9e806c9550daaaeab9dd26dfdc32631a66394c1553a9709b','2026-12-01 03:47:20'),('008_techfine_inverter_products.sql','128c0328d1c0c217e2869358850fbdbd42a534be655aadf6472da70f711e6a33','2026-12-01 06:29:09'),('009_shinefar_pv_modules.sql','1c28b7a74b1865c24861ee1ed7a9492c98fb3103eb6a87cd423008beca871157','2026-12-01 06:37:15'),('010_supplier_contact_fields.sql','69aae875c2b4392dd7e404bd2f1a3ca7f11b52ff0dfdc61308369eb01e9c0b2c','2026-12-01 07:23:10'),('011_supplier_catalog.sql','9b77c59bed7c338581d1eefc6efb7e2ea18b30b93bd7282f73ed9d24a1ad76c3','2026-12-01 07:23:10'),('012_supplier_service_email.sql','d9870ba6a580d9ed5b772fc63ba71c27e3a10f914572462dbe19678b8cbd4b2b','2026-12-01 07:28:09'),('013_supplier_emails.sql','f7c4d2ce56d11f722ba6c121f9744b64dd038f3b3fb19b11170c6da51023980b','2026-12-01 07:32:25'),('014_supplier_phone_intl.sql','d2de86cf3fec03349a4f2a055d21ca9a26afeb10fff73a5e991b0d4953350af0','2026-12-01 07:55:42'),('015_people_phone_intl.sql','b2339fa780197ba1bf8e227b79325b59bdfce62cc336b8b022db90d446e85cad','2026-12-01 08:00:32'),('016_store_phone_intl.sql','ebdd9a904a7d74b338b372fbab75e9457be31b98f1cedac1d45fb4ebf814da97','2026-12-01 08:05:37'),('017_phone_prefix_fix.sql','f8a02b871cf00ae692bfb97b7c86a670c9f49c80df63fdc526e10ab5dabec499','2026-12-01 08:07:09'),('018_supplier_techfine_contacts.sql','db38564f8a4ccaba9cc1679024d5233907f08f86e30bee217b6c3497d954dda3','2026-12-01 08:09:08'),('019_felicity_battery.sql','5051116c24131ef16ede910da3348096682f5664a110196b5e526699f3de83d6','2026-12-01 08:16:44'),('020_felicity_battery_v2.sql','b3ba823ddbca66ae3f488cd61dbcd4b88f5d2e731b95b4c4c0dfe78acea4c376','2026-12-01 08:19:00'),('021_presales_flow.sql','8a5f3d590d46c745b7132a2115990c0eb42444f03ceebf1d50c57eff5c97514c','2026-12-01 09:56:36'),('022_felicity_batteries_series.sql','6d18cb794133f3661def7c287724d9d59c79c9cf0559cbbb7d9c4cfd9b6dc7c0','2026-12-01 10:27:20'),('023_permissions.sql','03df0a6d40c64d2f0137e83943bfcb136a883f56a519a223e49a54aa90f71592','2026-12-01 18:42:36'),('024_product_sale_price_margin_30.sql','226c5eaf6a0768727f709f14ccba335234f3d86a51dd3c620707df0cfdbb1ddf','2026-12-02 02:57:45'),('025_customer_created_by.sql','5cbf802c7dc763dabc5caebfcc92b73d0038bf8b8b382a373c1554737ca6cacd','2026-12-02 03:08:51'),('026_products_english.sql','4b24bc69f98605141a98fb7604e35228143694529a2a92700675ab6684b8ebad','2026-12-02 03:37:51'),('027_customer_delete_requests.sql','3d146a14388685b969db1e49512dcafe7601fd67127123f6feaccb76b491e59c','2026-12-07 07:08:52'),('028_felicity_ivam_inverter.sql','ee157cf20166a060fec3d2def2d4b5a2d37f4e45661962109cc30d2a3055f614','2026-12-07 07:08:35'),('029_felicity_ivam_8048p1g1.sql','f8b7eadd1480d3fe8a9debc740043e0fa02abd487f33b828629629f48c47d0bb','2026-12-07 07:08:35'),('030_felicity_ivam_12048p1g1.sql','aa4ccd54211b19d514028c366a7088885eb51af9221d178dcebe4583c150c467','2026-12-07 07:08:35'),('031_felicity_fla24200wg2_update.sql','1f22b5da3ab770249bb21aa3b80668aa832267129ac4e5fdeb0fd2470951928f','2026-12-07 07:08:35'),('032_felicity_fla48100_update.sql','3af052d2f13132e61197142d8e4eb29d26e0f941b6fa3737ee2a02d88f3508d1','2026-12-07 07:08:35'),('033_felicity_fla48200.sql','c9ab4210812439a96191d20ba603fd973a5b8d47c35a2d7247759aba2e42d69e','2026-12-07 07:08:35'),('034_felicity_fla48300tg2_update.sql','5ec844a198ae2d45d16a4c9496f54bedda1e67c193e247c72d75dcb0106b413c','2026-12-07 07:08:35'),('035_felicity_fla48350tg2_update.sql','4e01c6b199780f621b58b188b40558dedc4619fb7ecbdeb45179fede0979de1d','2026-12-07 07:08:35'),('036_felicity_flh48100ug2_update.sql','37843108a9d59fa33029aa09bb977323de7e57f3d0ba8ad33c6941c77d81a530','2026-12-07 07:08:35'),('037_felicity_flh48100ug2_supplement.sql','c427c0a9d2cf93024534166f52523d8655c9824fdfd93edc26dac54aa86397b4','2026-12-07 07:08:35'),('038_felicity_ivgm_series.sql','29256885a134aa0ffd255cdda17928f00a367f9694755ba730a4e569ede5832c','2026-12-07 07:08:35'),('039_felicity_ivgm_high_power.sql','f8e32580453f2c0188793a242ad198578bc0c63cecf96b1eca3caf50067bd7bb','2026-12-07 07:08:35'),('040_cecep_module_710w.sql','94aca220ab14101133ee5282095e847183608c778c10bd4fc81e5454ed08114a','2026-12-07 07:08:35'),('041_customer_delete_two_stage.sql','93814b64215c0a50faf5c82a4b5ee2f4de34bc4986b3c038b730d272e34dcbcc','2026-12-07 07:34:15'),('042_customer_levels_leads.sql','0390daef82d8acded3855d3a82aff4c30a050462bef0f8fdb853670d342fb75a','2026-12-07 09:06:41'),('043_customer_scoring_tags.sql','763756ad08696b9205833274095100e7fe8d1d64c86002590206c393a95f6a3c','2026-12-07 09:06:42'),('044_customer_level_english_description.sql','365dade4e44fc1e5371e1f83fc4c71cf110cfec0793888143c8b093b173b8b03','2026-12-07 09:06:42'),('045_customer_level_admin_only.sql','e8817449501da5221ac469a362fb802db786531fb65633a5e2f6535e1fb931d7','2026-12-07 09:06:42'),('046_customer_level_multilingual_description.sql','ecfc22346fbe75e3e9f043fff50aa51a321d3d24ea384ad6afc58c800efe779b','2026-12-07 09:06:42'),('047_customer_multilingual_owner_approval.sql','1ab7baade0c6ca42387ddb6fb5203fe2cb5897735581841857e27b1e91b5d5f2','2026-12-07 09:06:42'),('048_store_monthly_targets.sql','dfdc95ac579b165b7c191151db62d12611e45e9b4ac178b9306e3a39aee2ba30','2026-12-07 10:00:56'),('049_lead_pool_source_claim.sql','4ccdb3a4b4a7e59b9988dd5541735484960f8206d768644b41006c15a3b36c8d','2026-12-07 10:26:34'),('050_customer_lead_telegram.sql','b54f656493f21ba9ee6456f5238a29baf2e15d3896b7615d54607b87dc08c8fc','2026-12-07 13:01:01'),('050_deal_equivalent.sql','8db009f257f5e95f8d89f04a2183e0cc6030b8d74ed4e7cfc37e30c611e953ed','2026-12-08 03:47:17'),('051_customer_lead_whatsapp_wechat.sql','dd1b4265067fd24014bb94e840272c340fcfc573c2be00221ed52c4e479fd596','2026-12-07 13:01:01'),('052_lead_claim_flow.sql','2f2c959cf208f5c112a3292711bb1200855ca33ccc15270fd5a6a558658f661d','2026-12-07 13:01:01'),('053_staff_monthly_targets.sql','0a5bd6ae2ae9437daaf5d49b5dfd2be51848206309a983b142261ae962faa6f5','2026-12-07 14:08:45'),('054_approval_flows.sql','f0fd3f782117fdf48ce0f7029558d938994e851fb1358fe91cac7dea50a2683d','2026-12-07 17:28:41'),('055_lead_claim_approval.sql','71ae72c1aad9005c2142dadd51cdc1385e7946abeab195be175c2b4a20467934','2026-12-08 04:08:46'),('056_structural_quotes.sql','a6fdfc7d2e68e3a1806a0990e6f52b4dd349db629b26ca6227764bc620b5d988','2026-12-08 10:26:46'),('057_engineer_store_scopes.sql','28aed9437b1be4b7cc5ff73547a6bc93e10e3f728a956218a416b360555ff722','2026-12-08 10:43:41'),('058_project_engineers_electrical_survey.sql','554f9a0059c95d88d54cec63d736a98234c6fba314609527d4b68678e1341607','2026-12-11 04:07:23'),('059_lead_quiz_scoring.sql','bdc152189d4a7805df3a4c81736ff3cc6a340b5e650eb4f39e79ea44b8c8aa5f','2026-12-11 04:07:23'),('060_lead_status_migration.sql','a0198a439649303148a7dff1a3949a34b0a0ea01888033e76dc4cd17023235d0','2026-12-11 04:07:23'),('061_prospects.sql','0201ffd39b532e44fc399b59f4362bceeb7a8146125b1ba8db73093e85b7fc3c','2026-12-11 04:07:23'),('062_customer_status_refunds.sql','7c0d9a4b1bd5e033837a36fe99540f0bc4b77b4478ee7ea58552f0a4e883a48e','2026-12-11 04:07:23'),('063_store_targets_funnel.sql','41a990c4bcb46aa6d69a7bf4f63664175aad6276fe06929290916b169b691876','2026-12-11 04:07:23'),('064_lead_duplicate_arbitration.sql','b8c961fb3cb927fd6c3517f47d5356fb3a5d5c86ad4e253f36faef823f8d8738','2026-12-11 04:07:23'),('065_customer_scoring_level.sql','b42aba16dd546014034e76a7a6b87bc44d596c9a794ae37e3b380886a4ade44a','2026-12-11 10:03:10'),('066_customer_level_score_range.sql','2c55396f229c89fd339d75ffae0ccdb36386b31cc71c3e5d8ceb27766c855eac','2026-12-11 10:53:57'),('067_prospect_levels_customer_tier.sql','8ed5dbb7fed15a07877fd1fae9dbe675e08b33d9a2ad3f997965a0a6bb03e6bc','2026-12-13 11:46:00'),('068_prospect_level_from_quiz.sql','b73504698ac210dd512a9ee219fc9b06378e67a534ca4835274f216d395b939c','2026-12-13 14:30:26'),('069_lead_prospect_quiz_customer_partner.sql','995fc5ac88fdcae1f83d222704f35937f8a2fd877c5687f97ca7886d61e019f8','2026-12-13 15:06:33'),('070_lead_provider_commission.sql','dfc4125daef985595aeaf0f0df6d1a6df8f3cee21a011eb1c7bd24340a5693e9','2026-12-13 20:23:38'),('071_commission_team_rate.sql','7880ed70d0b5736fc7fa4a095b584c4ee5100a6cdfc8ba2cfb863e0933fac61f','2026-12-15 08:12:55'),('072_commission_default_rates.sql','549b4dea21666fdbd461e98d271446d37087b89abab32c8a653515888b71cca4','2026-12-15 08:12:55'),('073_project_phase_workflow.sql','e09c7da510c2b163b3cdcf0adfc838ab98256c7453342905b3823263cee93adb','2026-12-15 08:12:55'),('074_project_delivery_controls.sql','6d12a62902f5c65acd9679de40bebcd46af94160e8b5d73cad2998300f1fa9b7','2026-12-15 08:12:56'),('075_project_stage_flow.sql','b4e11bfccc37c2e4832f9f833883edfe091942c0fb3fd4089bc4db3b19e6eade','2026-12-15 08:12:56'),('076_project_assembly_items.sql','85785ef33c7f03facf6a0cb3dd54f1a20e214f397cd8f898047ae1dee4a4c1e9','2026-12-15 08:12:56'),('077_survey_ground_fields.sql','51b0d9aea4da6ef2406586c9d765b94f19fb12861d7945d268636e9278b3122d','2026-12-15 08:12:56'),('078_commissioning_ct_check.sql','01a83645826c1c046f78cb8f6294ef70a783308e57de0a0ba013b14d842c3605','2026-12-15 08:12:56'),('079_felicity_price_list_202612.sql','d9c4e2e8a0611f839d4bca7745c02254780cf9fc78d6e3a39fcaf4b4464053b6','2026-12-15 12:09:49'),('080_felicity_ivem8048_ii.sql','bb7f39bf9993561a7e66c13b4ecd2481f5e3f141cdbc71822a877968ab836281','2026-12-15 12:09:49'),('081_felicity_ivem12048_ii.sql','9a6f9b4c37e4799edb241488825c91cb73ad41bd2a3a17566136fa4502fe2e1b','2026-12-15 12:09:49'),('082_felicity_active_status_sync.sql','95cc4aaeea3c9f760c14009b89f6690cdb28197b1f002c7c15a8dad1f8aee513','2026-12-15 12:09:49');
/*!40000 ALTER TABLE `schema_migrations` ENABLE KEYS */;

--
-- Table structure for table `service_feedback`
--

DROP TABLE IF EXISTS `service_feedback`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_feedback` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `store_id` bigint NOT NULL,
  `order_id` bigint DEFAULT NULL,
  `request_id` bigint DEFAULT NULL,
  `project_id` bigint DEFAULT NULL,
  `customer_name` varchar(80) DEFAULT NULL,
  `score` tinyint NOT NULL DEFAULT '5',
  `tags` varchar(255) DEFAULT NULL,
  `comment` text,
  `channel` varchar(20) NOT NULL DEFAULT 'phone',
  `created_by` bigint DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_feedback_store` (`store_id`),
  KEY `idx_feedback_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `service_feedback`
--

/*!40000 ALTER TABLE `service_feedback` DISABLE KEYS */;
/*!40000 ALTER TABLE `service_feedback` ENABLE KEYS */;

--
-- Table structure for table `service_orders`
--

DROP TABLE IF EXISTS `service_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_orders` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_no` varchar(40) NOT NULL,
  `request_id` bigint DEFAULT NULL,
  `project_id` bigint DEFAULT NULL,
  `customer_id` bigint DEFAULT NULL,
  `store_id` bigint NOT NULL,
  `type` varchar(20) NOT NULL DEFAULT 'repair',
  `engineer_id` bigint DEFAULT NULL,
  `engineer_name` varchar(80) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'created',
  `scheduled_at` datetime DEFAULT NULL,
  `started_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `labor_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
  `material_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
  `total_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
  `description` text,
  `solution` text,
  `created_by` bigint DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `order_no` (`order_no`),
  KEY `idx_order_store` (`store_id`),
  KEY `idx_order_status` (`status`),
  KEY `idx_order_request` (`request_id`),
  KEY `idx_order_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `service_orders`
--

/*!40000 ALTER TABLE `service_orders` DISABLE KEYS */;
/*!40000 ALTER TABLE `service_orders` ENABLE KEYS */;

--
-- Table structure for table `service_requests`
--

DROP TABLE IF EXISTS `service_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_requests` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `request_no` varchar(40) NOT NULL,
  `store_id` bigint NOT NULL,
  `customer_id` bigint DEFAULT NULL,
  `customer_name` varchar(80) DEFAULT NULL,
  `customer_phone` varchar(30) DEFAULT NULL,
  `project_id` bigint DEFAULT NULL,
  `warranty_status` varchar(20) NOT NULL DEFAULT 'unknown',
  `source` varchar(20) NOT NULL DEFAULT 'phone',
  `category` varchar(20) NOT NULL DEFAULT 'repair',
  `priority` varchar(10) NOT NULL DEFAULT 'normal',
  `response_due_at` datetime DEFAULT NULL,
  `onsite_due_at` datetime DEFAULT NULL,
  `first_response_at` datetime DEFAULT NULL,
  `quote_required` tinyint NOT NULL DEFAULT '0',
  `quote_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `quote_confirmed_at` datetime DEFAULT NULL,
  `quote_confirmed_by_name` varchar(80) DEFAULT NULL,
  `title` varchar(120) DEFAULT NULL,
  `description` text,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `assigned_to` bigint DEFAULT NULL,
  `assigned_to_name` varchar(80) DEFAULT NULL,
  `assigned_at` datetime DEFAULT NULL,
  `resolved_at` datetime DEFAULT NULL,
  `closed_at` datetime DEFAULT NULL,
  `created_by` bigint DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `request_no` (`request_no`),
  KEY `idx_req_store` (`store_id`),
  KEY `idx_req_status` (`status`),
  KEY `idx_req_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `service_requests`
--

/*!40000 ALTER TABLE `service_requests` DISABLE KEYS */;
INSERT INTO `service_requests` VALUES (3,'SR20261202-0002',3,14,'sandra','+85512333333',10,'unknown','phone','repair','normal',NULL,NULL,NULL,0,0.00,NULL,NULL,NULL,'leaking from the roff','pending',NULL,NULL,NULL,NULL,NULL,13,'Ngorn Veth','2026-12-02 17:28:25','2026-12-02 17:28:25');
/*!40000 ALTER TABLE `service_requests` ENABLE KEYS */;

--
-- Table structure for table `service_visits`
--

DROP TABLE IF EXISTS `service_visits`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `service_visits` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_id` bigint NOT NULL,
  `engineer_id` bigint DEFAULT NULL,
  `engineer_name` varchar(80) DEFAULT NULL,
  `arrived_at` datetime DEFAULT NULL,
  `left_at` datetime DEFAULT NULL,
  `result` varchar(20) NOT NULL DEFAULT 'pending',
  `note` text,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_visit_order` (`order_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `service_visits`
--

/*!40000 ALTER TABLE `service_visits` DISABLE KEYS */;
/*!40000 ALTER TABLE `service_visits` ENABLE KEYS */;

--
-- Table structure for table `staff_monthly_targets`
--

DROP TABLE IF EXISTS `staff_monthly_targets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `staff_monthly_targets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint unsigned NOT NULL,
  `user_id` bigint unsigned NOT NULL,
  `target_month` char(7) NOT NULL,
  `converted_deal_target` decimal(12,2) NOT NULL DEFAULT '0.00',
  `new_customer_target` decimal(12,2) NOT NULL DEFAULT '0.00',
  `valid_lead_target` int NOT NULL DEFAULT '0',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `updated_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_staff_month` (`store_id`,`user_id`,`target_month`),
  KEY `idx_staff_target_month` (`target_month`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `staff_monthly_targets`
--

/*!40000 ALTER TABLE `staff_monthly_targets` DISABLE KEYS */;
INSERT INTO `staff_monthly_targets` VALUES (1,3,13,'2026-12',1.00,5.00,10,1,'系统管理员',1,'系统管理员','2026-12-08 01:25:00','2026-12-08 01:25:00'),(2,3,15,'2026-12',1.00,5.00,10,1,'系统管理员',1,'系统管理员','2026-12-08 01:25:08','2026-12-08 01:25:08');
/*!40000 ALTER TABLE `staff_monthly_targets` ENABLE KEYS */;

--
-- Table structure for table `stock_movements`
--

DROP TABLE IF EXISTS `stock_movements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_movements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint unsigned NOT NULL,
  `product_id` bigint unsigned NOT NULL,
  `type` varchar(20) NOT NULL,
  `qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `before_qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `after_qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `unit_cost` decimal(14,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `ref_type` varchar(30) DEFAULT NULL,
  `ref_id` bigint unsigned DEFAULT NULL,
  `operator_id` bigint unsigned DEFAULT NULL,
  `operator_name` varchar(80) DEFAULT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_movements_store_product` (`store_id`,`product_id`),
  KEY `idx_movements_ref` (`ref_type`,`ref_id`)
) ENGINE=InnoDB AUTO_INCREMENT=54 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stock_movements`
--

/*!40000 ALTER TABLE `stock_movements` DISABLE KEYS */;
INSERT INTO `stock_movements` VALUES (3,3,38,'out',5.000,20.000,15.000,1.00,5.00,'material_issue',1,1,'系统管理员','项目领料 MI20261202-0001','2026-12-02 04:11:36');
/*!40000 ALTER TABLE `stock_movements` ENABLE KEYS */;

--
-- Table structure for table `stocks`
--

DROP TABLE IF EXISTS `stocks`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stocks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint unsigned NOT NULL,
  `product_id` bigint unsigned NOT NULL,
  `qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `safety_qty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `cost_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_stocks_store_product` (`store_id`,`product_id`)
) ENGINE=InnoDB AUTO_INCREMENT=30 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stocks`
--

/*!40000 ALTER TABLE `stocks` DISABLE KEYS */;
/*!40000 ALTER TABLE `stocks` ENABLE KEYS */;

--
-- Table structure for table `store_monthly_targets`
--

DROP TABLE IF EXISTS `store_monthly_targets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `store_monthly_targets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint unsigned NOT NULL,
  `target_month` char(7) NOT NULL,
  `season_type` enum('peak','off') NOT NULL DEFAULT 'peak',
  `season_coefficient` decimal(4,2) NOT NULL DEFAULT '1.00',
  `target_tier` varchar(40) NOT NULL DEFAULT 'standard',
  `equivalent_mode` enum('capacity','revenue') NOT NULL DEFAULT 'capacity',
  `converted_deal_target` decimal(12,2) NOT NULL DEFAULT '0.00',
  `new_customer_target` decimal(12,2) NOT NULL DEFAULT '0.00',
  `valid_lead_target` int NOT NULL DEFAULT '0',
  `new_lead_target` int NOT NULL DEFAULT '0',
  `lead_to_prospect_target` int NOT NULL DEFAULT '0',
  `prospect_deal_target` int NOT NULL DEFAULT '0',
  `deal_amount_target` decimal(12,2) NOT NULL DEFAULT '0.00',
  `baseline_conversion_rate` decimal(5,2) NOT NULL DEFAULT '0.00',
  `adjust_remark` varchar(255) DEFAULT NULL,
  `status` enum('active','inactive') NOT NULL DEFAULT 'active',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `updated_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_store_month` (`store_id`,`target_month`),
  KEY `idx_target_month` (`target_month`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `store_monthly_targets`
--

/*!40000 ALTER TABLE `store_monthly_targets` DISABLE KEYS */;
INSERT INTO `store_monthly_targets` VALUES (1,3,'2026-12','peak',1.00,'conservative','capacity',2.00,8.00,12,0,0,0,0.00,33.00,NULL,'active',14,'Zhang Mincan',1,'系统管理员','2026-12-07 17:08:33','2026-12-08 01:25:43');
/*!40000 ALTER TABLE `store_monthly_targets` ENABLE KEYS */;

--
-- Table structure for table `stores`
--

DROP TABLE IF EXISTS `stores`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `stores` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(120) NOT NULL,
  `region` varchar(120) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `manager_name` varchar(80) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_stores_code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `stores`
--

/*!40000 ALTER TABLE `stores` DISABLE KEYS */;
INSERT INTO `stores` VALUES (3,'ST0001','SolarHub Kampot','Kampot','T & Y Store','+855965359759','Zhang Mincan','active','2026-11-30 10:20:27','2026-12-01 08:07:09');
/*!40000 ALTER TABLE `stores` ENABLE KEYS */;

--
-- Table structure for table `structural_quote_items`
--

DROP TABLE IF EXISTS `structural_quote_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `structural_quote_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `structural_quote_id` bigint unsigned NOT NULL,
  `item_type` enum('labor','purchased_material','inventory_material') NOT NULL,
  `name` varchar(160) NOT NULL,
  `spec` varchar(255) DEFAULT NULL,
  `unit` varchar(40) DEFAULT NULL,
  `qty` decimal(12,3) NOT NULL DEFAULT '0.000',
  `unit_price` decimal(14,2) NOT NULL DEFAULT '0.00',
  `amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `product_id` bigint unsigned DEFAULT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `sort` int NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_structural_quote_items` (`structural_quote_id`)
) ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `structural_quote_items`
--

/*!40000 ALTER TABLE `structural_quote_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `structural_quote_items` ENABLE KEYS */;

--
-- Table structure for table `structural_quotes`
--

DROP TABLE IF EXISTS `structural_quotes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `structural_quotes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `status` enum('draft','pending','approved','rejected') NOT NULL DEFAULT 'draft',
  `version` int NOT NULL DEFAULT '1',
  `total_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
  `remark` varchar(500) DEFAULT NULL,
  `merged_quote_id` bigint unsigned DEFAULT NULL,
  `submitted_by` bigint unsigned DEFAULT NULL,
  `submitted_by_name` varchar(80) DEFAULT NULL,
  `submitted_at` datetime DEFAULT NULL,
  `reviewed_by` bigint unsigned DEFAULT NULL,
  `reviewed_by_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_remark` varchar(500) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_structural_quote_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `structural_quotes`
--

/*!40000 ALTER TABLE `structural_quotes` DISABLE KEYS */;
/*!40000 ALTER TABLE `structural_quotes` ENABLE KEYS */;

--
-- Table structure for table `suppliers`
--

DROP TABLE IF EXISTS `suppliers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `suppliers` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(160) NOT NULL,
  `contact` varchar(80) DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `email` varchar(120) DEFAULT NULL,
  `service_contact` varchar(80) DEFAULT NULL,
  `service_phone` varchar(40) DEFAULT NULL,
  `service_email` varchar(120) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_suppliers_code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `suppliers`
--

/*!40000 ALTER TABLE `suppliers` DISABLE KEYS */;
INSERT INTO `suppliers` VALUES (3,'SUP0101','昆仑新能源 Kunlun New Energy','荣昆仑 Rong Michael','+85568588188','3080635710@qq.com','Hu Fei','+855718936298','463130272@qq.com','Kunlun New Energy, Phnom Penh, Cambodia','active','2026-12-01 07:23:10','2026-12-01 07:55:42'),(4,'SUP0102','广州菲利斯 Felicity Solar','李海威','+855715392202','alex@felicitysolar.com','戴隆黔','+855713529845','dailongqian@felicitysolar.com','Felicity, Orkide, Street 2004, Phnom Penh, Cambodia','active','2026-12-01 07:23:10','2026-12-01 07:57:57'),(5,'SUP0103','大海欣欣 Dahai Solar','朱善珍','+85570711346','dahaixinxin.kh@gmail.com','Zhu Shanzhen','+85570711346','dahaixinxin.kh@gmail.com','Dahai Solar, Street 92, Phnom Penh, Cambodia','active','2026-12-01 07:23:10','2026-12-01 07:57:29'),(6,'SUP0104','中节能太阳能 CECEP Solar','Sun Yanqin',NULL,NULL,NULL,NULL,NULL,'No.9 Beishan Road, Zhenjiang New District, Zhenjiang City, Jiangsu Province, P.R.China','active','2026-12-01 07:23:10','2026-12-01 07:43:01'),(7,'SUP0105','广东泰琪丰 Techfine','谢先生','+8613923179435','995991210@qq.com','霍展鹏（霍工）','+8613690238702',NULL,NULL,'active','2026-12-01 07:36:50','2026-12-01 08:09:08');
/*!40000 ALTER TABLE `suppliers` ENABLE KEYS */;

--
-- Table structure for table `surveys`
--

DROP TABLE IF EXISTS `surveys`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `surveys` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `site_type` varchar(20) DEFAULT NULL,
  `survey_no` varchar(40) NOT NULL,
  `engineer_id` bigint unsigned DEFAULT NULL,
  `engineer_name` varchar(80) DEFAULT NULL,
  `survey_date` date DEFAULT NULL,
  `roof_type` varchar(40) DEFAULT NULL,
  `roof_area` decimal(12,2) DEFAULT NULL,
  `roof_condition` varchar(255) DEFAULT NULL,
  `land_type` varchar(80) DEFAULT NULL,
  `foundation_type` varchar(80) DEFAULT NULL,
  `grid_distance` decimal(8,2) DEFAULT NULL,
  `grid_phase` varchar(20) DEFAULT NULL,
  `meter_no` varchar(80) DEFAULT NULL,
  `remarks` varchar(1000) DEFAULT NULL,
  `photo_ids` json DEFAULT NULL,
  `ac_cable_product_id` bigint unsigned DEFAULT NULL,
  `ac_cable_length` decimal(10,2) DEFAULT NULL,
  `dc_cable_product_id` bigint unsigned DEFAULT NULL,
  `dc_cable_length` decimal(10,2) DEFAULT NULL,
  `electrical_remarks` varchar(500) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'draft',
  `submitted_at` datetime DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_surveys_project` (`project_id`),
  UNIQUE KEY `uk_surveys_no` (`survey_no`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `surveys`
--

/*!40000 ALTER TABLE `surveys` DISABLE KEYS */;
INSERT INTO `surveys` VALUES (3,8,NULL,'SV20261202-0002',7,'TEST结构','2026-12-02','彩钢瓦',6.00,'good',NULL,NULL,NULL,'三相',NULL,NULL,'[]',NULL,NULL,NULL,NULL,NULL,'submitted','2026-12-02 15:48:41',13,'2026-12-02 07:17:02','2026-12-02 07:48:41'),(4,10,NULL,'SV20261203-0001',7,'TEST结构','2026-12-03','彩钢瓦',0.00,'perfect',NULL,NULL,NULL,'三相',NULL,NULL,'[]',NULL,NULL,NULL,NULL,NULL,'draft',NULL,13,'2026-12-03 09:00:56','2026-12-03 09:00:56');
/*!40000 ALTER TABLE `surveys` ENABLE KEYS */;

--
-- Table structure for table `sys_sequences`
--

DROP TABLE IF EXISTS `sys_sequences`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sys_sequences` (
  `name` varchar(40) NOT NULL,
  `period` varchar(20) NOT NULL,
  `seq_value` bigint unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`name`,`period`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `sys_sequences`
--

/*!40000 ALTER TABLE `sys_sequences` DISABLE KEYS */;
INSERT INTO `sys_sequences` VALUES ('acceptance','20261202',1),('acceptance','20261215',1),('change_order','20261215',1),('contract','202612',2),('customer','ALL',35),('engineer','ALL',5),('file','20261215',2),('issue','20261202',1),('issue','20261215',1),('lead','20261207',1),('lead','20261208',1),('lead','20261209',3),('lead','20261214',2),('lead','20261215',2),('lead','20261216',1),('product','ALL',143),('project','202612',16),('prospect','ALL',1),('prospect_level','ALL',4),('quote','202612',5),('receipt','20261201',2),('receipt','20261202',6),('receipt','20261215',9),('sales_order','20261201',5),('sales_order','20261202',3),('sales_order','20261215',8),('service_order','20261202',1),('service_order','20261215',1),('service_request','20261202',2),('service_request','20261215',1),('store','ALL',2),('supplier','ALL',105),('survey','20261201',1),('survey','20261202',2),('survey','20261203',1),('survey','20261215',1),('tool','202612',1),('tool_loan','20261215',1),('warranty','202612',2);
/*!40000 ALTER TABLE `sys_sequences` ENABLE KEYS */;

--
-- Table structure for table `tool_loans`
--

DROP TABLE IF EXISTS `tool_loans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tool_loans` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `loan_no` varchar(40) NOT NULL,
  `project_id` bigint unsigned NOT NULL,
  `tool_id` bigint unsigned NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'borrowed',
  `borrowed_by` bigint unsigned DEFAULT NULL,
  `borrowed_by_name` varchar(80) DEFAULT NULL,
  `borrowed_at` datetime DEFAULT NULL,
  `delivered_by` bigint unsigned DEFAULT NULL,
  `delivered_by_name` varchar(80) DEFAULT NULL,
  `delivered_at` datetime DEFAULT NULL,
  `returned_by` bigint unsigned DEFAULT NULL,
  `returned_by_name` varchar(80) DEFAULT NULL,
  `returned_at` datetime DEFAULT NULL,
  `remark` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tool_loans_no` (`loan_no`),
  KEY `idx_tool_loans_project` (`project_id`,`id`),
  KEY `idx_tool_loans_tool` (`tool_id`,`status`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `tool_loans`
--

/*!40000 ALTER TABLE `tool_loans` DISABLE KEYS */;
/*!40000 ALTER TABLE `tool_loans` ENABLE KEYS */;

--
-- Table structure for table `tools`
--

DROP TABLE IF EXISTS `tools`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tools` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `name` varchar(160) NOT NULL,
  `spec` varchar(255) DEFAULT NULL,
  `serial_no` varchar(80) DEFAULT NULL,
  `store_id` bigint unsigned NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'available',
  `created_by` bigint unsigned DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tools_code` (`code`),
  UNIQUE KEY `uk_tools_serial` (`serial_no`),
  KEY `idx_tools_store_status` (`store_id`,`status`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `tools`
--

/*!40000 ALTER TABLE `tools` DISABLE KEYS */;
/*!40000 ALTER TABLE `tools` ENABLE KEYS */;

--
-- Table structure for table `user_delete_codes`
--

DROP TABLE IF EXISTS `user_delete_codes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_delete_codes` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint unsigned NOT NULL,
  `code_hash` varchar(120) NOT NULL,
  `expires_at` datetime NOT NULL,
  `used_at` datetime DEFAULT NULL,
  `requested_by` bigint unsigned NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_udc_user` (`user_id`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=11 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_delete_codes`
--

/*!40000 ALTER TABLE `user_delete_codes` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_delete_codes` ENABLE KEYS */;

--
-- Table structure for table `user_stores`
--

DROP TABLE IF EXISTS `user_stores`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_stores` (
  `user_id` bigint unsigned NOT NULL,
  `store_id` bigint unsigned NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`,`store_id`),
  KEY `idx_user_stores_store` (`store_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `user_stores`
--

/*!40000 ALTER TABLE `user_stores` DISABLE KEYS */;
INSERT INTO `user_stores` VALUES (18,3,'2026-12-08 10:43:41'),(19,3,'2026-12-08 10:43:41');
/*!40000 ALTER TABLE `user_stores` ENABLE KEYS */;

--
-- Table structure for table `users`
--

DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `username` varchar(60) NOT NULL,
  `password_hash` varchar(120) NOT NULL,
  `name` varchar(80) NOT NULL,
  `role` varchar(40) NOT NULL,
  `store_id` bigint unsigned DEFAULT NULL,
  `phone` varchar(40) DEFAULT NULL,
  `email` varchar(120) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `last_login_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_users_username` (`username`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_store` (`store_id`)
) ENGINE=InnoDB AUTO_INCREMENT=55 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `users`
--

/*!40000 ALTER TABLE `users` DISABLE KEYS */;
INSERT INTO `users` VALUES (1,'admin','$2a$10$MnmpLR8Sv8ZFn2WQAxKbw.hwa5rS2DwhcK6mEnueBF/99wTn9c0tK','系统管理员','admin',NULL,NULL,NULL,'active','2026-12-16 11:09:42','2026-11-29 09:18:53','2026-12-16 03:09:42'),(13,'ngorn.veth','$2a$10$uap2YMmuoxV3HvbBoIjKBeQ2wUvHd8sqvqzRpDWjGU.wSGZ2VzhFq','Ngorn Veth','store_clerk',3,'+855081983022','ngorn.veth@heitu.tech','active','2026-12-16 11:00:23','2026-11-30 08:08:45','2026-12-16 03:00:23'),(14,'zhang.mincan','$2a$10$IpB43y5HXJG.iQYO7uNwFeOUkG.UYU06HkJUAr5WFy/cNb2zuHamu','Zhang Mincan','store_manager',3,'+8550965359759','zhang.mincan@heitu.tech','active','2026-12-13 11:34:58','2026-11-30 10:21:59','2026-12-13 03:34:58'),(15,'yib.thou','$2a$10$L1qTWxsfxObbJC5DP3.4veVNXis2RYR5WZI1XcR.GGVcxnW8C3j0K','Yib Thou','store_clerk',3,'+855093938855','tib.thou@heitu.tech','active','2026-12-16 11:09:54','2026-11-30 11:03:32','2026-12-16 03:09:54'),(21,'ker.virakyuth','$2a$10$tjxLrK72.nD7n/xlM4CUt.y/n8Ht4kfi9Lfrnht/fUgcnf72d6h3G','Ker Virakyuth','structural_engineer',NULL,NULL,'ker.virakyuth@heitu.tech','active','2026-12-15 21:04:17','2026-12-08 10:28:38','2026-12-15 13:04:17'),(36,'zhang.xiaoxing','$2a$10$DU3MoypXVQ32xz12n3qFK.VDq/EJHapA1jPzzPz9f.UjE3BuzS97q','Zhang Xiaoxing','warehouse',NULL,'+85569503487','zhang.xiaoxing@heitu.tech','active','2026-12-15 20:19:22','2026-12-15 09:44:52','2026-12-15 12:19:22');
/*!40000 ALTER TABLE `users` ENABLE KEYS */;

--
-- Table structure for table `warranties`
--

DROP TABLE IF EXISTS `warranties`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `warranties` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `project_id` bigint unsigned NOT NULL,
  `warranty_no` varchar(40) NOT NULL,
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `scope` varchar(255) DEFAULT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_warranties_no` (`warranty_no`),
  UNIQUE KEY `uk_warranties_project` (`project_id`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `warranties`
--

/*!40000 ALTER TABLE `warranties` DISABLE KEYS */;
/*!40000 ALTER TABLE `warranties` ENABLE KEYS */;

--
-- Table structure for table `warranty_claims`
--

DROP TABLE IF EXISTS `warranty_claims`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `warranty_claims` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `claim_no` varchar(40) NOT NULL,
  `store_id` bigint NOT NULL,
  `project_id` bigint NOT NULL,
  `warranty_id` bigint DEFAULT NULL,
  `request_id` bigint DEFAULT NULL,
  `service_order_id` bigint DEFAULT NULL,
  `issue_type` varchar(40) DEFAULT NULL,
  `description` text,
  `status` varchar(20) NOT NULL DEFAULT 'submitted',
  `claim_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `approved_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
  `reviewer_id` bigint DEFAULT NULL,
  `reviewer_name` varchar(80) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_note` varchar(255) DEFAULT NULL,
  `created_by` bigint DEFAULT NULL,
  `created_by_name` varchar(80) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `claim_no` (`claim_no`),
  KEY `idx_claim_store` (`store_id`),
  KEY `idx_claim_status` (`status`),
  KEY `idx_claim_project` (`project_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `warranty_claims`
--

/*!40000 ALTER TABLE `warranty_claims` DISABLE KEYS */;
/*!40000 ALTER TABLE `warranty_claims` ENABLE KEYS */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-16 11:19:47
