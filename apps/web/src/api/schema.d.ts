/** 此文件由 OpenAPI 契约自动生成，禁止手动编辑 */
export interface paths {
    "/admin/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 获取当前面板账号 */
        get: operations["consoleCurrentUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 管理员列出面板账号 */
        get: operations["consoleListUsers"];
        put?: never;
        /** 管理员添加面板账号 */
        post: operations["consoleCreateUser"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/auth/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 当前登录账号修改密码 */
        post: operations["consoleChangePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 管理员删除面板账号
         * @description 账号的会话失效，保留文件。初始管理员和当前登录账号不可删除
         */
        delete: operations["consoleDeleteUser"];
        options?: never;
        head?: never;
        /** 管理员更新账号密码、角色或权限范围 */
        patch: operations["consoleUpdateUser"];
        trace?: never;
    };
    "/admin/v1/uploads/init": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 初始化分片上传会话 */
        post: operations["adminInitChunkUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/uploads/{id}/chunks/{index}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 上传单个分片 */
        put: operations["adminUploadChunk"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/uploads/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 完成分片上传并生成文件记录 */
        post: operations["adminCompleteChunkUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/uploads/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 取消分片上传 */
        delete: operations["adminAbortChunkUpload"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/uploads/url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 通过远程 URL 拉取并上传文件 */
        post: operations["adminUploadFromUrl"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 分页列出文件
         * @description 管理员可以列出所有文件，普通用户只列出自己的文件。按创建时间倒序，同时间按 ID 倒序
         */
        get: operations["adminListFiles"];
        put?: never;
        /**
         * 代理上传文件
         * @description 请求体为文件原始字节，Content-Type 表示媒体类型。先建立 pending，上传成功后 ready。失败返回 error.file_id 供管理员排查。此阶段 mock 单文件最多 8 MiB，总量 32 MiB；不表示生产全局限制。private 为默认值；不支持私有的实例拒绝 private。Public 入口需要 upload scope
         */
        post: operations["adminUploadFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/files/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 读取文件记录
         * @description 可查看 pending、ready、deleting 和安全错误代码
         */
        get: operations["adminGetFile"];
        put?: never;
        post?: never;
        /**
         * 删除文件或重试删除
         * @description Public 需要 delete scope 且拥有该文件。pending 不允许删除，须人工排查。先进入 deleting，Telegram 只移除元数据，其他实例先删除远端再清理元数据。失败保留 deleting 与定位信息，可重复 DELETE 重试
         */
        delete: operations["adminDeleteFile"];
        options?: never;
        head?: never;
        /** 更新文件名称、所在文件夹或可见性 */
        patch: operations["adminUpdateFile"];
        trace?: never;
    };
    "/admin/v1/folders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出文件夹 */
        get: operations["adminListFolders"];
        put?: never;
        /** 创建文件夹 */
        post: operations["adminCreateFolder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/folders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 删除空文件夹 */
        delete: operations["adminDeleteFolder"];
        options?: never;
        head?: never;
        /** 重命名或移动文件夹 */
        patch: operations["adminUpdateFolder"];
        trace?: never;
    };
    "/admin/v1/shares": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出分享链接 */
        get: operations["adminListShares"];
        put?: never;
        /** 创建分享链接并可选设置有效期 */
        post: operations["adminCreateShare"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/shares/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 删除分享记录 */
        delete: operations["adminDeleteShare"];
        options?: never;
        head?: never;
        /** 修改分享有效期或停止/恢复分享 */
        patch: operations["adminUpdateShare"];
        trace?: never;
    };
    "/admin/v1/files/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 下载文件内容
         * @description 只有 ready 可下载。public 可匿名下载；private 需要所属 Key 的 read scope 或 Admin 入口的管理员 JWT。无权访问 private 返回 404。有 Authorization 时无效令牌仍返回 401。mock 的 auto 使用 proxy，direct 明确返回 422；不签发虚假预签名 URL。响应不缓存，不支持 Range 或断点续传
         */
        get: operations["adminDownloadFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 管理员登录
         * @description mock 管理员在进程启动时由环境配置初始化；D1 管理员仅在空表中首次初始化，之后复用已保存的摘要。支持通过节点配对密钥查询初始化状态或同步凭据。共享的进程级保护最多每分钟 10 次登录尝试，不是生产分布式限流。Token 仅保存在前端内存，退出或刷新清除本地 Token
         */
        post: operations["adminLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/auth/pair/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 校验节点 API Key 并查询初始化状态 */
        post: operations["adminPairStatus"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/auth/pair/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 使用节点 API Key 初始化或重置同步管理员账号密码 */
        post: operations["adminPairSync"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/system": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查看运行环境 */
        get: operations["adminGetSystem"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/instances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出存储实例 */
        get: operations["adminListInstances"];
        put?: never;
        /** 添加存储实例 */
        post: operations["adminCreateInstance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/instances/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 删除没有关联文件的实例
         * @description 被任意状态文件引用时返回 409
         */
        delete: operations["adminDeleteInstance"];
        options?: never;
        head?: never;
        /**
         * 修改实例名称或启用状态
         * @description 禁用只拒绝新上传；已存在文件仍可读取与删除。Provider 与私有访问能力不可修改，避免已有文件发生可见性变化
         */
        patch: operations["adminUpdateInstance"];
        trace?: never;
    };
    "/admin/v1/keys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 列出 API Key 安全信息 */
        get: operations["adminListKeys"];
        put?: never;
        /** 创建 API Key */
        post: operations["adminCreateKey"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/admin/v1/keys/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 启用、禁用或永久撤销密钥
         * @description revoked 为永久终态；不删除 Key ID 及其文件归属。disabled 可恢复。变更在后续请求认证时生效
         */
        patch: operations["adminSetKeyStatus"];
        trace?: never;
    };
    "/admin/v1/keys/{id}/rotate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 轮换 API Key
         * @description 保持 Key ID 与状态，立即替换密钥哈希；旧密钥失效，不提供过渡期。已撤销的 Key 不允许轮换
         */
        post: operations["adminRotateKey"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        ConsoleUser: {
            id: string;
            username: string;
            /** @enum {string} */
            role: "admin" | "member";
            scopes?: ("read" | "upload" | "delete" | "share")[];
            allowed_instances?: string[] | null;
            instance_scopes?: {
                [key: string]: ("read" | "upload" | "delete" | "share")[];
            } | null;
            disabled?: boolean;
        };
        Error: {
            error: {
                code: string;
                message: string;
                file_id?: string;
            };
        };
        File: {
            /** Format: uuid */
            id: string;
            /** @description UTF-8 最多 255 字节，不含路径分隔符或控制字符。 */
            name: string;
            content_type: string;
            size: number;
            instance_id: string;
            owner_id: string;
            /** @enum {string} */
            visibility: "private" | "public";
            /** @enum {string} */
            state: "pending" | "ready" | "deleting";
            /** @description 安全错误代码；空字符串表示没有记录错误。 */
            last_error: string;
            folder_id?: string | null;
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            updated_at: string;
        };
        FilePage: {
            items: components["schemas"]["File"][];
            total: number;
            limit: number;
            offset: number;
        };
        Folder: {
            /** Format: uuid */
            id: string;
            name: string;
            parent_id: string | null;
            owner_id: string;
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            updated_at: string;
        };
        FolderList: {
            items: components["schemas"]["Folder"][];
        };
        Share: {
            /** Format: uuid */
            id: string;
            code: string;
            title: string;
            file_ids: string[];
            file_count: number;
            owner_id: string;
            /** @enum {string} */
            status: "active" | "expired" | "revoked";
            allow_video_play: boolean;
            expires_at: string | null;
            revoked_at: string | null;
            /** Format: date-time */
            created_at: string;
            /** Format: date-time */
            updated_at: string;
        };
        ShareList: {
            items: components["schemas"]["Share"][];
        };
        LoginInput: {
            username: string;
            /** Format: password */
            password: string;
        };
        LoginResult: {
            access_token: string;
            /** @constant */
            token_type: "Bearer";
            /** Format: date-time */
            expires_at: string;
        };
        PairStatusInput: {
            api_key: string;
        };
        PairStatusResult: {
            initialized: boolean;
            username?: string;
        };
        PairSyncInput: {
            api_key: string;
            username: string;
            /** Format: password */
            password: string;
            reset?: boolean;
        };
        System: {
            /** @enum {string} */
            mode: "mock" | "d1" | "sqlite";
            /** @enum {string} */
            backend: "go" | "worker-ts";
            version: string;
            /** @description API 单文件直传上限（字节），0 表示不限制，存储实例可有更低的限制 */
            max_file_bytes: number;
            /**
             * @description mock 总量限制；持久化模式为 null，实际容量由 Provider 决定
             * @enum {integer|null}
             */
            max_total_bytes: 33554432 | null;
            /** @enum {string} */
            database: "memory" | "d1" | "sqlite";
            real_providers: boolean;
        };
        Instance: {
            id: string;
            name: string;
            /** @enum {string} */
            provider: "s3" | "telegram" | "github" | "discord" | "huggingface" | "webdav";
            private_supported: boolean;
            secret_ref: string;
            enabled: boolean;
            configured?: boolean;
            /** Format: date-time */
            created_at: string;
        };
        InstanceList: {
            items: components["schemas"]["Instance"][];
        };
        CreateInstance: {
            name: string;
            /** @enum {string} */
            provider: "s3" | "telegram" | "github" | "discord" | "huggingface" | "webdav";
            /** @description 实例是否具备真实私有访问能力。mock 仅模拟此策略，真实接入时必须核验上游权限。 */
            private_supported: boolean;
            secret_ref?: string;
            /** @description 可选的内联存储源凭据（仅写入保存，不回传明文）。 */
            credentials?: {
                [key: string]: unknown;
            };
        };
        UpdateInstance: {
            name?: string;
            enabled?: boolean;
            credentials?: {
                [key: string]: unknown;
            };
        };
        APIKey: {
            /** Format: uuid */
            id: string;
            name: string;
            prefix: string;
            scopes: ("upload" | "read" | "delete")[];
            /** @enum {string} */
            status: "enabled" | "disabled" | "revoked";
            expires_at: string | null;
            /** Format: date-time */
            created_at: string;
        };
        KeyList: {
            items: components["schemas"]["APIKey"][];
        };
        CreateKey: {
            name: string;
            scopes: ("upload" | "read" | "delete")[];
            /**
             * @description 默认永不过期；指定时必须晚于当前时间
             * @default null
             */
            expires_at: string | null;
        };
        KeySecret: {
            api_key: components["schemas"]["APIKey"];
            /** @description 仅本次响应展示。不可记录日志或在前端持久保存。 */
            secret: string;
        };
        UpdateKey: {
            /** @enum {string} */
            status: "enabled" | "disabled" | "revoked";
        };
    };
    responses: {
        /** @description 请求失败。error.code 是稳定机器代码，error.message 是可本地化说明。上传或删除失败时可包含 file_id 供排查。状态码包括 400、401、403、404、409、413、422、429、500、502、503，具体语义见操作说明。 */
        Error: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    consoleCurrentUser: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 当前账号 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConsoleUser"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    consoleListUsers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 账号列表 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["ConsoleUser"][];
                    };
                };
            };
            default: components["responses"]["Error"];
        };
    };
    consoleCreateUser: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    username: string;
                    /** @description 长度按 UTF-8 字节限制。 */
                    password: string;
                    /** @enum {string} */
                    role: "admin" | "member";
                    scopes?: ("read" | "upload" | "delete" | "share")[];
                    allowed_instances?: string[] | null;
                    instance_scopes?: {
                        [key: string]: ("read" | "upload" | "delete" | "share")[];
                    } | null;
                    disabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 创建成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConsoleUser"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    consoleChangePassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    current_password: string;
                    new_password: string;
                };
            };
        };
        responses: {
            /** @description 密码已更新 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    consoleDeleteUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 账号已删除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    consoleUpdateUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    password?: string;
                    /** @enum {string} */
                    role?: "admin" | "member";
                    scopes?: ("read" | "upload" | "delete" | "share")[];
                    allowed_instances?: string[] | null;
                    instance_scopes?: {
                        [key: string]: ("read" | "upload" | "delete" | "share")[];
                    } | null;
                    disabled?: boolean;
                };
            };
        };
        responses: {
            /** @description 更新成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConsoleUser"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminInitChunkUpload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    instance_id: string;
                    file_name: string;
                    content_type: string;
                    total_size: number;
                    total_chunks: number;
                    chunk_size?: number;
                    /** @enum {string} */
                    visibility?: "public" | "private";
                    folder_id?: string | null;
                };
            };
        };
        responses: {
            /** @description 分片上传会话已创建 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        upload_id: string;
                        chunk_size: number;
                    };
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminUploadChunk: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                index: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/octet-stream": string;
            };
        };
        responses: {
            /** @description 分片已上传 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        index: number;
                        size: number;
                    };
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminCompleteChunkUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 文件已创建 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["File"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminAbortChunkUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 分片上传已取消 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    adminUploadFromUrl: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uri */
                    url: string;
                    /** Format: uuid */
                    instance_id: string;
                    file_name?: string;
                    /** @enum {string} */
                    visibility?: "public" | "private";
                    folder_id?: string | null;
                };
            };
        };
        responses: {
            /** @description 文件已创建 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["File"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListFiles: {
        parameters: {
            query?: {
                /** @description 文件名包含搜索，最多 50 UTF-8 字节。 */
                q?: string;
                /** @description state */
                state?: "pending" | "ready" | "deleting";
                /** @description visibility */
                visibility?: "private" | "public";
                /** @description instance_id */
                instance_id?: string;
                /** @description 所在文件夹 ID，传入 root 筛选根目录文件。 */
                folder_id?: string;
                /** @description limit */
                limit?: number;
                /** @description offset */
                offset?: number;
                /** @description 排序方式 */
                sort?: "created_desc" | "created_asc" | "name_asc" | "name_desc" | "size_desc" | "size_asc";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FilePage"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminUploadFile: {
        parameters: {
            query: {
                /** @description 文件名 */
                name: string;
                /** @description 目标存储实例 */
                instance_id: string;
                /** @description visibility */
                visibility?: "private" | "public";
                /** @description 目标文件夹 ID，留空则放入根目录。 */
                folder_id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "*/*": string;
            };
        };
        responses: {
            /** @description 内容与元数据均已就绪 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["File"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminGetFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["File"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminDeleteFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 删除完成，无响应体 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    adminUpdateFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    folder_id?: string | null;
                    /** @enum {string} */
                    visibility?: "private" | "public";
                };
            };
        };
        responses: {
            /** @description 已移动 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["File"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListFolders: {
        parameters: {
            query?: {
                /** @description 父文件夹 ID；传入 root 仅列出根目录，省略时列出全部文件夹。 */
                parent_id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FolderList"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminCreateFolder: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    parent_id?: string | null;
                };
            };
        };
        responses: {
            /** @description 创建成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Folder"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminDeleteFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已删除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    adminUpdateFolder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    parent_id?: string | null;
                };
            };
        };
        responses: {
            /** @description 更新成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Folder"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListShares: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 分享列表 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShareList"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminCreateShare: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    file_ids: string[];
                    expires_at?: string | null;
                    allow_video_play?: boolean;
                };
            };
        };
        responses: {
            /** @description 创建成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Share"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminDeleteShare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已删除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    adminUpdateShare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    expires_at?: string | null;
                    allow_video_play?: boolean;
                    revoked?: boolean;
                };
            };
        };
        responses: {
            /** @description 更新成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Share"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminDownloadFile: {
        parameters: {
            query?: {
                /** @description mode */
                mode?: "auto" | "proxy" | "direct";
            };
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 流式文件内容，Content-Disposition 为 attachment。 */
            200: {
                headers: {
                    /** @description 浏览器以附件处理，文件名经过编码。 */
                    "Content-Disposition"?: string;
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "*/*": string;
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResult"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminPairStatus: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PairStatusInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PairStatusResult"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminPairSync: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PairSyncInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResult"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminGetSystem: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["System"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListInstances: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InstanceList"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminCreateInstance: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInstance"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Instance"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminDeleteInstance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已删除 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            default: components["responses"]["Error"];
        };
    };
    adminUpdateInstance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateInstance"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Instance"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminListKeys: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeyList"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminCreateKey: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateKey"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeySecret"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminSetKeyStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateKey"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["APIKey"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
    adminRotateKey: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 稳定资源 ID。 */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeySecret"];
                };
            };
            default: components["responses"]["Error"];
        };
    };
}
