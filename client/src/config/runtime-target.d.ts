export interface RuntimeTarget {
    clientVersion: string;
    target: 'dev' | 'qa' | 'prod';
    appId: string;
    baseLibrary: string;
    transport: 'http' | 'wx-cloud';
    baseUrl?: string;
    env?: string;
    service?: string;
}
export declare const runtimeTarget: RuntimeTarget;
