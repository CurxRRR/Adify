import { createJob } from '../bridge/server.mjs';

const result = await createJob({ targets: ['rhino'], safeMode: true, prompt: '新建一座精致的两层现代别墅，建筑约16米宽12米深，总高7米，带平屋顶、错动白色体块、大面积落地窗、深色窗框、木饰面、二层露台栏杆、入口台阶、前院泳池和树木。按构件建模，保持室内留空与门窗洞口。' });
console.log(JSON.stringify({ id: result.id, status: result.status, modelFile: result.modelFile, objectCount: result.objectCount, message: result.message }));
