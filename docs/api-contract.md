# API 鍚堝悓锛氬巶搴?FactoryFlow

鐗堟湰锛歷1.9.0锛?026-12-01锛?鍓嶇紑锛歚/api/v1`锛汣ontent-Type锛歚application/json`锛堥檮浠朵笂浼犱负 multipart锛屽鍑轰负 xlsx锛夈€?鎴愬姛锛歚{ "data": ..., "requestId": "..." }`锛涘け璐ワ細`{ "error": { "code": "...", "message": "...", "details": ... }, "requestId": "..." }`銆?
璁よ瘉锛欻ttpOnly Cookie `fx_session`锛堟祻瑙堝櫒锛夋垨 `Authorization: Bearer <token>`锛堣剼鏈紱鐧诲綍涓嶈繑鍥?token锛岄渶浠?Cookie 鍙栵級銆傚啓鎿嶄綔鑻ョ敤 Cookie锛屾牎楠?`Origin`銆?
## 1. 閫氱敤绾﹀畾

| 椤?| 绾﹀畾 |
| --- | --- |
| 瑙掕壊 | `ADMIN`銆乣LOGISTICS`銆乣PRODUCTION`銆乣QC`銆乣PACKING` |
| 骞傜瓑 | 鍏抽敭鍐欐搷浣滆姹?`Idempotency-Key: 8-128 浣?[A-Za-z0-9_-]`锛涘悓閿悓浣撹繑鍥炲師缁撴灉锛屽悓閿紓浣?409 |
| 鍒嗛〉 | `page` 浠?1 璧凤紝`pageSize` 1-100锛涚ǔ瀹氭帓搴?`created_at DESC, id DESC` |
| 鏃ユ湡 | `dueDate` 涓?`YYYY-MM-DD`锛堝寳浜椂闂存棩鏈熻涔夛級锛涗簨浠朵负 ISO8601 UTC |
| 閲戦 | 杈撳叆 `unitPrice` 涓哄瓧绗︿覆/鏁板瓧锛屾渶澶氫袱浣嶅皬鏁帮紱杈撳嚭 `unitPrice`/`amount` 涓轰袱浣嶅皬鏁板瓧绗︿覆锛涙暟鎹簱鏁存暟鍒?|
| 鏁伴噺 | 姝ｆ暣鏁帮紙`1..1,000,000`锛?|
| 绌哄垪琛?| `items: []`锛屼笉杩斿洖鏍蜂緥鏁版嵁 |
| 閿欒鐮?| `VALIDATION_ERROR(400)`銆乣UNAUTHENTICATED(401)`銆乣FORBIDDEN(403)`銆乣NOT_FOUND(404)`銆乣CONFLICT(409)`銆乣STOCK_INSUFFICIENT(409)`銆乣INVALID_STATE(409)`銆乣QUANTITY_EXCEEDED(409)`銆乣FEATURE_NOT_ENABLED(409)`銆乣FILE_TOO_LARGE(413)`銆乣UNSUPPORTED_FILE_TYPE(415)`銆乣RATE_LIMITED(429)`銆乣INTERNAL_ERROR(500)` |
| requestId | 鏈嶅姟绔敓鎴?UUID锛屽搷搴斿ご `X-Request-Id`锛屽璁″彲鍏宠仈 |

## 2. 绔偣娓呭崟

### 2.1 浼氳瘽涓庤处鎴?
| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 | 骞傜瓑 |
| --- | --- | --- | --- |
| `POST /auth/login` | 鍏紑 | 鐢ㄦ埛鍚?瀵嗙爜鐧诲綍锛涜缃?Cookie锛涢檺娴?5 娆?10 鍒嗛挓 | 鈥?|
| `GET /auth/me` | 宸茶璇?| 褰撳墠涓讳綋銆佽鑹层€侀儴闂?| 鈥?|
| `POST /auth/logout` | 宸茶璇?| 鎾ら攢褰撳墠浼氳瘽 | 鈥?|
| `GET /auth/demo-accounts` | 鍏紑锛堜粎 DEMO_MODE锛?| 鍚堟垚婕旂ず璐﹀彿锛涚敓浜ц繑鍥?404 | 鈥?|
| `GET /auth/password-policy` | 鍏紑 | 杩斿洖瀵嗙爜闀垮害涓庡搱甯岀畻娉曡鏄?| 鈥?|
| `GET /users` | ADMIN | 鍛樺伐璐﹀彿鍒楄〃锛堝彲鎸?`role`/`search`锛?| 鈥?|
| `POST /users` | ADMIN | 鏂板鍛樺伐璐﹀彿锛堢敤鎴峰悕銆佸鍚嶃€佽鑹层€侀儴闂ㄣ€佸垵濮嬪瘑鐮侊級 | 鈥?|
| `PATCH /users/:id` | ADMIN | 淇敼濮撳悕/閮ㄩ棬/鍚仠/閲嶇疆瀵嗙爜锛涘仠鐢ㄦ垨鏀瑰瘑鎾ら攢鏃т細璇?| 鈥?；密码只保存哈希，管理员不可查看明文，只能重置 |

### 2.2 鍩虹鏁版嵁

| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 |
| --- | --- | --- |
| `GET/POST /customers`銆乣PATCH /customers/:id` | ADMIN | 瀹㈡埛锛涚紪鐮佸敮涓€锛涘仠鐢ㄤ笉鍒犻櫎 |
| `GET/POST /suppliers`銆乣PATCH /suppliers/:id` | ADMIN | 渚涘簲鍟?|
| `GET/POST /parts`銆乣PATCH /parts/:id` | ADMIN | 閰嶄欢锛堝悕绉般€佽鏍笺€佸崟浣嶏級 ；列表额外返回 `lastPurchasePriceCents`（最近一次采购价，无历史为 null） |
| `GET/POST /departments` | ADMIN | 閮ㄩ棬鍒楄〃/鏂板锛堢被鍒?PRODUCTION/LOGISTICS/QC/PACKING锛?|

### 2.3 璁㈠崟

| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 | 骞傜瓑 |
| --- | --- | --- | --- |
| `GET /orders` | ADMIN | 鍒楄〃锛沗status`銆乣keyword`銆佸垎椤碉紱`archived=1` 鏌ョ湅褰掓。鍗?| 鈥?|
| `GET /orders/archive-preview` | ADMIN | 棰勮鏌愭湀鍙綊妗ｅ凡瀹屾垚璁㈠崟 | 鈥?|
| `POST /orders/archive-month` | ADMIN | 鍐欐湀鎶?xlsx/csv 鍒?ARCHIVE_DIR锛屽啀鏍囪 archived_at | 蹇呴渶 |
| `POST /orders` | ADMIN | 寤哄崟锛堝崟鏄庣粏锛夛紱`customerId` 鎴?`customerName`銆乣item.partId` 鎴?`item.partName` 浜岄€変竴锛涜鍗曞彿鍚庣鐢熸垚 | 蹇呴渶 |
| `GET /orders/:id` | ADMIN | 璇︽儏 + summary + profit + stages | 鈥?|
| `GET /orders/:id/timeline` | ADMIN | 鏃堕棿绾夸簨浠?| 鈥?|
| `GET /orders/:id/profit` | ADMIN | 鍒╂鼎 | 鈥?|
| `GET /orders/:id/operation-summary` | ADMIN | 鏁伴噺涓?allowedActions | 鈥?|
| `GET /order-statuses` | ADMIN | 鐘舵€佹灇涓句笌涓枃 | 鈥?|
| `PATCH /orders/:id/status` | ADMIN | **鏄庣‘鎷掔粷** 409锛岄槻姝㈢粫杩囧姩浣?| 鈥?|
| `POST /orders/:id/withdraw` | ADMIN | 鎾ゅ洖杩涜涓鍗曪紙闈炲緟閲囪喘/闈炲畬鎴愶級锛屽師鍥犲繀濉紱涓嬫父闃熷垪/鍐欏叆鎷掔粷 | 蹇呴渶 |
| `DELETE /orders/:id` | ADMIN | 鏍囪鍒犻櫎宸叉挙閿€/宸叉挙鍥炴垨宸插畬鎴愯鍗?| 蹇呴渶 |

### 2.4 閲囪喘銆佸埌璐с€佺敓浜?
| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 | 骞傜瓑 |
| --- | --- | --- | --- |
| `POST /orders/:id/purchase-orders` | ADMIN | 涓€鍗曚竴閲囪喘鍗曘€佸崟閰嶄欢锛沗supplierId`/`supplierName`銆乣item.partId`/`item.partName` 浜岄€変竴 | 蹇呴渶 |
| `GET /purchase-orders/:id` | ADMIN | 閲囪喘鍗?+ 鏄庣粏 + 鍒拌揣 | 鈥?|
| `GET /orders/:id/arrivals` | ADMIN | 璇ヨ鍗曞埌璐ф眹鎬?| 鈥?|
| `POST /purchase-items/:id/arrivals` | LOGISTICS | 鐧昏鏈鍒拌揣锛涚疮璁♀墹閲囪喘閲?| 蹇呴渶 |
| `POST /orders/:id/production-orders` | ADMIN | 涓嬪彂鐢熶骇浠诲姟锛涘埌榻愬悗鍙媶澶氶儴闂紱绱鍒嗛厤鈮よ鍗曢噺 | 蹇呴渶 |
| `POST /orders/batch/confirm-shipment` | ADMIN | 鎵归噺纭鍖呰瓒抽噺璁㈠崟鍙戣揣锛?-50 寮狅紱鏁存壒鏍￠獙 | 蹇呴渶 |
| `POST /orders/batch/delete` | ADMIN | 鎵归噺杞垹闄ゅ凡鎾ら攢/宸插畬鎴愯鍗曪紱1-50 寮狅紱鏁存壒鏍￠獙 | 蹇呴渶 |
| `POST /orders/:id/cancel` | ADMIN | 12h 鍐呮挙閿€寰呴噰璐鍗曪紱鍘熷洜蹇呭～ | 蹇呴渶 |
| `GET /production-orders/:id` | ADMIN | 浠诲姟璇︽儏涓庡弽棣?| 鈥?|
| `PATCH /production-orders/:id/price-visibility` | ADMIN | 鍗曚环寮€鍏?| 蹇呴渶 |
| `GET /tablet/production/my-tasks` | PRODUCTION | 鏈儴闂ㄨ繘琛屼腑浠诲姟锛涗环鏍艰鍓?| 鈥?|
| `GET /tablet/production/history` | PRODUCTION | 鏈儴闂ㄥ巻鍙蹭换鍔?| 鈥?|
| `POST /production-orders/:id/feedbacks` | PRODUCTION | 鏈儴闂ㄥ弽棣堬紱绱鈮や换鍔￠噺 | 蹇呴渶 |
| `GET /orders/:id/production` | ADMIN | 鐢熶骇浠诲姟姹囨€?| 鈥?|
| `GET /tablet/logistics/history` | LOGISTICS | 鍒拌揣/鍙戣揣鍘嗗彶锛堟渶杩?100 鏉★級 | 鈥?|
| `GET /tablet/qc/history` | QC | 璐ㄦ褰曞叆/澶勭疆鍘嗗彶锛堟渶杩?100 鏉★級 | 鈥?|
| `GET /tablet/packing/history` | PACKING | 鍖呰鍘嗗彶锛堟渶杩?100 鏉★級 | 鈥?|

### 2.5 璐ㄦ銆佸寘瑁呫€佸彂璐?
| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 | 骞傜瓑 |
| --- | --- | --- | --- |
| `POST /orders/:id/dispatch-qc` | ADMIN | 鐢熶骇鍏ㄩ儴瀹屾垚鍚庝笅鍙戣川妫€锛涜繑宸ヨˉ浜у悗鍙妫€ | 蹇呴渶 |
| `GET /tablet/qc/queue` | QC | 寰呭綍鍏ヨ川妫€浠诲姟 | 鈥?|
| `POST /production-orders/:id/qc-records` | QC | 鍏ㄦ锛涘悎鏍?涓嶅悎鏍?妫€楠岄噺锛涘厑璁镐笂鎶ヤ笉鍚堟牸 | 蹇呴渶 |
| `POST /qc-records/:id/decision` | ADMIN | PASS / REWORK / SCRAP锛涙湁涓嶅悎鏍间笉鑳?PASS锛涜繑宸?鎶ュ簾閫€鍥炵敓浜?| 蹇呴渶 |
| `GET /orders/:id/qc` | ADMIN | 璐ㄦ璁板綍 | 鈥?|
| `POST /orders/:id/dispatch-packing` | ADMIN | 鏀捐鍚庡彲涓嬪彂 | 蹇呴渶 |
| `GET /tablet/packing/queue` | PACKING | 鍙寘瑁呬换鍔?| 鈥?|
| `POST /orders/:id/packing-records` | PACKING | 鏁伴噺鈮ゅ彲鍖呰鍓╀綑 | 蹇呴渶 |
| `GET /orders/:id/packing-summary` | ADMIN | 鏀捐/鍖呰/鍙戣揣姹囨€?| 鈥?|
| `POST /orders/:id/trigger-shipment` | ADMIN | 鍖呰杈惧埌搴斾氦閲忓悗瑙﹀彂 | 蹇呴渶 |
| `GET /tablet/logistics/queue` | LOGISTICS | 鍒拌揣/鍙戣揣闃熷垪锛涙棤浠锋牸 | 鈥?|
| `POST /orders/:id/shipments` | LOGISTICS | 鏁伴噺鈮ゅ彲鍙?搴斾氦鍓╀綑锛涜冻閲忓畬鎴?| 蹇呴渶 |
| `GET /orders/:id/shipping-summary` | ADMIN | 鍙戣揣姹囨€?| 鈥?|

### 2.6 鎾ら攢/鍒犻櫎杈圭晫

| 鏂规硶/璺緞 | 瑙掕壊 | 缁撴灉 |
| --- | --- | --- |
| `POST /arrival-records/:id/cancel` | 宸茶璇?| 409 `FEATURE_NOT_ENABLED`锛團 鏈惎鐢級 |
| `POST /production-feedbacks/:id/cancel` | 宸茶璇?| 409 |
| `POST /qc-records/:id/cancel` | 宸茶璇?| 409 |
| `POST /packing-records/:id/cancel` | 宸茶璇?| 409 |
| `POST /shipment-records/:id/cancel` | 宸茶璇?| 409 |
| `DELETE /{涓婅堪璧勬簮}/:id` | 宸茶璇?| 409锛屼笟鍔¤褰曚笉鍏佽鍒犻櫎 |

### 2.7 搴撳瓨

| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 | 骞傜瓑 |
| --- | --- | --- | --- |
| `GET /inventory/parts?search=` | ADMIN | 閰嶄欢鍙婂叾鐜板瓨閲忥紙鏃犺褰曟樉绀?0锛?| 鈥?|
| `GET /inventory/products?search=` | ADMIN | 鎴愬搧搴撳瓨 | 鈥?|
| `POST /inventory/parts/adjust` | ADMIN | `{partId,delta,reason,sourceOrderId?}`锛涢潪闆舵暣鏁?| 蹇呴渶 |
| `POST /inventory/products/adjust` | ADMIN | `{productName,spec,delta,reason,sourceOrderId?}` | 蹇呴渶 |
| `GET /inventory/parts/:id/logs` | ADMIN | `:id` 涓洪厤浠?ID锛涙祦姘?| 鈥?|
| `GET /inventory/products/:id/logs` | ADMIN | `:id` 涓烘垚鍝佸簱瀛?ID锛涙祦姘?| 鈥?|

### 2.8 闄勪欢銆佸鍑恒€侀€氱煡銆佺湅鏉裤€佸紓甯搞€佸璁°€佸仴搴?
### 璁㈠崟娴佹按

| 鏂规硶 | 璺緞 | 瑙掕壊 | 璇存槑 |
| --- | --- | --- | --- |
| GET | `/finance/summary` | ADMIN | 瀹炴椂姹囨€婚攢鍞銆侀噰璐垚鏈€佺敓浜у畬鎴愭垚鏈€佸埄娑︺€佹瘺鍒╃巼涓庢寜璁㈠崟鏄庣粏锛涙挙閿€鍗曞垪鍑轰絾涓嶈鍏ュ悎璁?|
| GET | `/finance/summary?months=6` | ADMIN | `months` 可选 1–36，默认 12；`periods.monthly` 返回对应月数，`periods.yearly` 固定最近 5 年；撤销/归档/删除不计入 |


| 鏂规硶/璺緞 | 瑙掕壊 | 璇存槑 |
| --- | --- | --- |
| `POST /orders/:id/attachments` | ADMIN | multipart `file`锛汸DF/PNG/JPG 鈮?0MB锛涙墿灞曞悕/MIME/榄旀暟涓€鑷?|
| `GET /exports/inventory.xlsx` | ADMIN | 閰嶄欢/鎴愬搧涓や釜宸ヤ綔琛ㄧ殑搴撳瓨鍙拌处 |
| `POST /departments` | ADMIN | 鏂板閮ㄩ棬锛涘悕绉般€佺被鍒紙PRODUCTION/LOGISTICS/QC/PACKING锛?|
| `PATCH /customers/:id` | ADMIN | 瀹㈡埛鍚嶇О/鑱旂郴鏂瑰紡/绋庡彿/鍦板潃锛涚◣鍙峰湴鍧€閫夊～ |
| `GET /orders/:id/attachments` | ADMIN | 闄勪欢鍒楄〃 |
| `GET /attachments/:id/download` | ADMIN | 閴存潈涓嬭浇锛宍Content-Disposition` |
| `GET /exports/orders.xlsx` | ADMIN | 鎸?`status`/`keyword`/`archived` 瀵煎嚭锛屼笌鍒楄〃鍚屽彛寰勶紱鏀寔 `CANCELLED` |
| `GET /exports/history` | ADMIN | 浠庡璁¤鍙栧鍑鸿褰曪紙F 鍒囩墖锛屼笉鏄畬鏁村鍑哄巻鍙诧級 |
| `GET /notifications?unreadOnly=1` | ADMIN | 閫氱煡鍒楄〃 + unreadCount |
| `GET /notifications/unread-count` | ADMIN | 鏈鏁?|
| `POST /notifications/:id/read` | ADMIN | 鍙兘鎿嶄綔鑷繁鐨勯€氱煡 |
| `POST /notifications/mark-all-read` | ADMIN | 鍏ㄩ儴宸茶锛團 鍒囩墖锛?|
| `DELETE /notifications/:id` | ADMIN | 鍒犻櫎鑷繁鐨勫崟鏉￠€氱煡 |
| `POST /notifications/clear-read` | ADMIN | 娓呯悊鍏ㄩ儴宸茶閫氱煡 |
| `GET /dashboard/summary` | ADMIN | 鐘舵€?鐢熶骇/鍒╂鼎/涓存湡/搴撳瓨/鏈€杩戣鍗?|
| `GET /dashboard/order-stats` | ADMIN | 鐘舵€佽鏁?|
| `GET /dashboard/profit-stats` | ADMIN | 鍒╂鼎姹囨€?|
| `GET /dashboard/production-kanban` | ADMIN | 鐢熶骇杩涘害 |
| `GET /dashboard/due-soon` | ADMIN | 7 澶╁唴涓存湡 |
| `GET /dashboard/inventory-overview` | ADMIN | 搴撳瓨姒傝 |
| `POST /tablet/exceptions` | 鐜板満瑙掕壊 | 鍏宠仈鑱岃矗鍐呰鍗曚笂鎶ュ紓甯?|
| `GET /tablet/exceptions` | 鐜板満瑙掕壊 | 鑷繁鐨勫紓甯?|
| `GET /tablet/order-options` | 鐜板満瑙掕壊 | 鍙叧鑱旇鍗曢€夐」 |
| `GET /exceptions` | ADMIN | 鍏ㄩ儴寮傚父 |
| `GET /exceptions/:id` | 涓婃姤浜?ADMIN | 寮傚父璇︽儏 |
| `POST /exceptions/:id/acknowledge` | ADMIN | 鍙楃悊寮傚父锛堝彲濉鏄庯級锛涗笂鎶ヤ汉鈥滄垜鐨勪笂鎶モ€濆彲瑙佺姸鎬?| 蹇呴渶 |
| `POST /exceptions/:id/resolve` | ADMIN | 瑙ｅ喅寮傚父锛岀粨璁哄繀濉紱涓婃姤浜衡€滄垜鐨勪笂鎶モ€濆彲瑙佺粨璁?| 蹇呴渶 |
| `POST /notifications/batch` | ADMIN | 鎵归噺鍒犻櫎鎴栨爣涓哄凡璇伙紙1鈥?00 鏉★級 | 蹇呴渶 |
| `GET /search?q=&limit=` | 宸茶璇?| 鍏ㄥ眬鎼滅储锛欰DMIN 鎼滃叏閮ㄨ鍗?瀹㈡埛/閰嶄欢锛涚墿娴?鐢熶骇/鍝佹帶/鍖呰鎸夎亴璐ｈ寖鍥村彧鎼滃綋鍓嶅彲澶勭悊璁㈠崟锛屽鎴?閰嶄欢涓虹┖锛涘彧璇伙紝涓嶈繑鍥炰环鏍?| 鈥?|
| `PATCH /exceptions/:id` | 鈥?| 涓嶆彁渚涳紙404锛夛紝閬垮厤閫氱敤鐘舵€佷慨鏀?| 鈥?|
| `GET /audit-logs` | ADMIN | 鍒嗛〉/璧勬簮/缁撴灉/鍏抽敭璇嶇瓫閫?|
| `DELETE/PATCH /audit-logs/:id` | ADMIN | 409锛屽璁′笉鍙敼鍒?|
| `GET /messages/recipients` | 宸茶璇?| 鍙仈绯荤殑鍏朵粬鍚敤璐﹀彿锛堟帓闄よ嚜宸憋級 |
| `GET /messages/inbox` | 宸茶璇?| 鏀朵欢绠?+ 鏈鏁?|
| `GET /messages/sent` | 宸茶璇?| 宸插彂閫佹秷鎭?|
| `GET /messages/unread-count` | 宸茶璇?| 鏈娑堟伅鏁?|
| `POST /messages` | 宸茶璇?| 鍙戞秷鎭紱`recipientId`銆乣body`銆佸彲閫?`orderId`锛涢渶骞傜瓑閿?|
| `POST /messages/:id/read` | 鎺ユ敹浜?| 鏍囪鑷繁鐨勬秷鎭凡璇?|
| `GET /health` | 鍏紑 | 杩涚▼瀛樻椿 |
| `GET /ready` | 鍏紑 | 鏁版嵁搴撴煡璇㈠氨缁?|

## 3. 鎺ュ彛鍗＄ず渚?
### 3.1 寤哄崟

- 闇€姹?鍦烘櫙锛歊03 / A04
- 鏂规硶璺緞锛歚POST /orders`
- 璁よ瘉/瑙掕壊锛欰DMIN锛沗Idempotency-Key` 蹇呴渶
- 璇锋眰锛?
```json
{
  "customerId": "cust-uuid",
  "dueDate": "2026-11-17",
  "note": "浜ゆ湡绾﹀畾锛堝悎鎴愶級",
  "item": {
    "partId": "part-uuid",
    "productName": "绮惧瘑浼犲姩绠变綋",
    "spec": "TB-220 / 闃虫瀬姘у寲",
    "quantity": 100,
    "unitPrice": "12.50"
  }
}
```

- 鎴愬姛 201锛歚{"data":{"id":"...","orderNo":"SO-20261103-0001","status":"PENDING_PURCHASE","statusLabel":"寰呴噰璐?},"requestId":"..."}`
- 鎷掔粷锛氬鎴蜂笉瀛樺湪/鍋滅敤 400锛涙暟閲?0/-1/灏忔暟 400锛涗氦鏈熸棭浜庝粖澶?400锛涚己灏戝箓绛夐敭 400锛涘悓閿紓浣?409銆?- 浜嬪姟/琛細`orders`銆乣order_items`銆乣order_timeline`銆乣audit_logs`銆乣idempotency_requests` 鍚屼簨鍔°€?- 閲嶈瘯锛氬悓閿悓浣撹繑鍥炲師璁㈠崟锛坄Idempotent-Replayed: true`锛夛紝涓嶇敓鎴愮浜屽紶銆?
### 3.2 鍒拌揣鐧昏

- 闇€姹?鍦烘櫙锛歊05 / A07
- 鏂规硶璺緞锛歚POST /purchase-items/:id/arrivals`
- 瑙掕壊锛歀OGISTICS
- 璇锋眰锛歚{"quantity":120,"note":"涓€娆″埌榻?}`
- 鎴愬姛 201锛歚{"data":{"id":"...","arrivedQty":120,"purchasedQty":120,"remainingQty":0,"fullyArrived":true}}`
- 鎷掔粷锛氶潪鐗╂祦 403锛涙暟閲忊墹0 鎴栭潪鏁存暟 400锛涚疮璁¤秴閲囪喘閲?409 `QUANTITY_EXCEEDED`锛涘悓閿紓浣?409銆?- 浜嬪姟/琛細`arrival_records`銆乣order_timeline`銆乣notifications`銆乣audit_logs`銆乣idempotency_requests`銆?- 閫氱煡锛氭瘡涓埌璐ц褰曚竴鏉＄鐞嗗憳閫氱煡锛宍dedupe_key=arrival:<id>:<adminId>`銆?
### 3.3 鎴愬搧搴撳瓨璋冩暣

- 闇€姹?鍦烘櫙锛歊14/R25 / A18/A19/A20
- 鏂规硶璺緞锛歚POST /inventory/products/adjust`
- 瑙掕壊锛欰DMIN锛沗Idempotency-Key` 蹇呴渶
- 璇锋眰锛歚{"productName":"绮惧瘑浼犲姩绠变綋","spec":"TB-220","delta":-7,"reason":"婕旂ず棰嗙敤","sourceOrderId":null}`
- 鎴愬姛 200锛歚{"data":{"inventoryId":"...","before":10,"delta":-7,"after":3,"logId":"...","productKey":"绮惧瘑浼犲姩绠变綋|tb-220"}}`
- 棣栨鍒涘缓锛歚delta` 蹇呴』 >0锛涗笉瀛樺湪鏃惰礋鏁?409锛涘苟鍙戜袱娆?+1 鏈€缁?2銆佷袱绗旀祦姘淬€?- 骞跺彂鎵ｅ噺锛氫袱涓?-7 浠?10 寮€濮嬶紝鍙湁涓€涓垚鍔燂紝鍙︿竴涓?409 `STOCK_INSUFFICIENT`锛屾渶缁?3銆?- 琛細`product_inventory`銆乣inventory_logs`銆乣audit_logs`銆乣idempotency_requests`銆?
### 3.4 鍙戣揣鐧昏

- 闇€姹?鍦烘櫙锛歊11 / A15
- 鏂规硶璺緞锛歚POST /orders/:id/shipments`
- 瑙掕壊锛歀OGISTICS
- 璇锋眰锛歚{"quantity":60,"carrier":"椤虹▼鐗╂祦锛堟紨绀猴級","trackingNo":"DEMO-TRK-1"}`
- 鎴愬姛 201锛歚{"data":{"id":"...","shippedQty":60,"orderedQty":100,"completed":false,"orderStatus":"SHIPPING"}}`
- 鎷掔粷锛氱鐞嗗憳鏈‘璁ゅ彂璐?409锛涙暟閲忚秴 `min(宸插寘瑁?宸插彂, 搴斾氦-宸插彂)` 409锛涘凡瀹屾垚缁х画鍙?409銆?- 瓒抽噺鏃讹細璁㈠崟缃?`COMPLETED`锛岃拷鍔?`ORDER_COMPLETED` 鏃堕棿绾垮苟閫氱煡绠＄悊鍛樸€?
### 3.5 鍐呴儴娑堟伅

- 鍦烘櫙锛氱幇鍦鸿鑹插彂鐜板埌璐х牬鎹燂紝鑱旂郴绠＄悊鍛橈紱绠＄悊鍛樹篃鍙互鑱旂郴鐜板満銆?- 鏂规硶璺緞锛歚POST /messages`
- 璁よ瘉锛氫换鎰忓惎鐢ㄨ鑹诧紱`Idempotency-Key` 蹇呴渶
- 璇锋眰锛歚{"recipientId":"user-uuid","orderId":"order-uuid","body":"澶栫鏈変汉涓虹牬鎹燂紝璇风‘璁ゆ槸鍚︽崲璐с€?}`
- 鎴愬姛 201锛歚{"data":{"id":"...","recipientName":"绯荤粺绠＄悊鍛?}}`
- 鎷掔粷锛氭帴鏀朵汉鍋滅敤/涓嶅瓨鍦?400锛涚粰鑷繁鍙?400锛涘叧鑱旇鍗曚笉鍦ㄨ亴璐ｈ寖鍥?404锛涢噸澶嶉敭寮備綋 409銆?- 璇诲彇锛歚GET /messages/inbox`锛堣繑鍥炴湭璇绘暟锛夈€乣GET /messages/sent`銆乣POST /messages/:id/read`锛堜粎鎺ユ敹浜猴級銆?- 琛細`internal_messages`銆乣audit_logs`銆乣idempotency_requests`锛涙秷鎭彧杩藉姞锛屼笉鎻愪緵鍒犻櫎銆?- 浜ゆ湡鎻愰啋锛團锛夛細璇诲彇 `GET /notifications` 鎴?`GET /notifications/unread-count` 鏃惰ˉ榻愶紱7 澶╁唴/閫炬湡銆佹湭瀹屾垚/鏈挙閿€璁㈠崟锛屾瘡璁㈠崟姣忓ぉ涓€鏉°€?
### 3.6 璁㈠崟鎵╁睍鎿嶄綔锛坴1.2锛?
- 澶氶儴闂ㄧ敓浜э細`POST /orders/:id/production-orders` 鍙娆¤皟鐢紱`quantity` 涓烘湰娆℃媶鍒嗘暟閲忥紝绱涓嶅緱瓒呰繃璁㈠崟搴斾氦閲忋€傝鍗曞湪 `IN_PRODUCTION` 鏃朵粛鍙柊澧炰换鍔★紝浣嗕笉鑳借秴杩囧墿浣欏彲鍒嗛厤閲忋€?- 鎾ら攢锛歚POST /orders/:id/cancel`锛岃姹?`{"reason":"瀹㈡埛涓存椂鍙栨秷"}`銆備粎 ADMIN锛涗粎 `PENDING_PURCHASE` 涓旀棤閲囪喘/鐢熶骇锛涘垱寤烘椂闂?鈮?2 灏忔椂锛涘啓鍏?`cancelled_at/cancelled_by/cancel_reason`銆乣ORDER_CANCELLED` 鏃堕棿绾垮拰瀹¤銆傛垚鍔熻繑鍥炴湁鏁堢姸鎬?`CANCELLED`锛涜秴鏃?`409` 涓?`details.code=CANCEL_WINDOW_EXPIRED`銆?- 鎵归噺纭鍙戣揣锛歚POST /orders/batch/confirm-shipment`锛岃姹?`{"orderIds":["..."]}`锛?-50 寮犮€佸幓閲嶃€傞€愬崟鏍￠獙 `PACKING` 涓斿凡鍖呰閲忊墺璁㈠崟閲忥紱浠讳竴涓嶆弧瓒虫暣鎵?409锛屼笉閮ㄥ垎鎵ц銆?- 鎵归噺鍒犻櫎锛歚POST /orders/batch/delete`锛岃姹?`{"orderIds":["..."]}`锛?-50 寮犮€佸幓閲嶃€傞€愬崟鏍￠獙宸叉挙閿€/宸插畬鎴愶紱浠讳竴涓嶆弧瓒虫暣鎵?409锛屼笉閮ㄥ垎鎵ц锛涘啓鍏?`deleted_at`銆乣ORDER_DELETED` 鏃堕棿绾夸笌瀹¤銆?- 瀹㈡埛绋庡彿/鍦板潃锛歚POST/PATCH /customers` 鍙€?`taxNo`銆乣address`锛涗笉浼犳垨绌轰覆涓嶆姤閿欍€?
## 4. 鍓嶇鐘舵€佷笌閿欒鏄犲皠

| 鎯呭喌 | 鍓嶇琛ㄧ幇 | 鏄惁鍙噸璇?|
| --- | --- | --- |
| 400 鍙傛暟閿欒 | 瀛楁/琛ㄥ崟閿欒锛屼繚鐣欒緭鍏?| 淇敼鍚庢柊鎰忓浘锛堟柊閿級 |
| 401 浼氳瘽澶辨晥 | 璺宠浆鐧诲綍锛屾彁绀洪噸鏂扮櫥褰?| 閲嶆柊鐧诲綍 |
| 403 瓒婃潈 | 鏄剧ず鐪熷疄鎷掔粷锛屼笉鍋囪鎴愬姛 | 鍚?|
| 404 璧勬簮涓嶅瓨鍦?鏃犳潈 | 鏄剧ず涓嶅瓨鍦ㄦ垨鏃犳潈 | 鍚?|
| 409 鏁伴噺/鐘舵€?骞傜瓑鍐茬獊 | 灞曠ず `details` 涓殑鍓╀綑閲?鐘舵€?| 鍚岄敭鍚屼綋閲嶈瘯锛涘紓浣撴崲閿?|
| 413/415 鏂囦欢 | 鏄庣‘绫诲瀷/澶у皬 | 淇敼鏂囦欢 |
| 缃戠粶涓柇/5xx | 鈥滅粨鏋滄湭鐭モ€濓紝淇濈暀鑽夌涓庡箓绛夐敭 | 鍘熼敭閲嶈瘯/鍒锋柊纭 |
| 2xx 鎴愬姛 | 鐢ㄦ湇鍔＄缁撴灉鍒锋柊锛屼笉鍋氫箰瑙傚姞鏁?| 鈥?|

## 5. 鍚堝悓涓庡疄鐜颁竴鑷存€?
鎺ュ彛瀹炵幇浣嶄簬 `backend/src/modules/*/routes.ts`锛涘墠绔皟鐢ㄤ綅浜?`frontend/src/lib/api.ts` 涓庡悇椤甸潰銆備慨鏀硅矾寰?瀛楁鏃跺繀椤诲悓鏃舵洿鏂版湰鏂囦欢銆乣docs/state-and-quantity.md`銆乣docs/permissions.md` 鍜屾祴璇曘€傚綋鍓嶇増鏈凡閫氳繃闆嗘垚娴嬭瘯涓庢祻瑙堝櫒闂幆楠岃瘉锛岃 [娴嬭瘯璁板綍](../tests/reports/2026-11-03-acceptance.md)銆?
